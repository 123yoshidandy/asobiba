/**
 * 画面（タイトル・ゲーム・種族・記録・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { RACES, POWERS, TERRAINS, SPECIALS, comboName } from './data.js';
import { getMap } from './map.js';
import {
    conquestTargets, dragonTargets, sorceryTargets, canAbandon, canDecline, canRoll, readyHand, redeployChecks,
    canFinishRedeploy, peaceOptions, canStoutDecline, defenseOf, conquestCost, regionsOf, attackBlock
} from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_DELAY_MS } from './game-controller.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import BoardView from './board-view.js';
import { symbolsSvg, icon, coinIcon, tokenSvg, PLAYER_COLORS } from './art.js';
import { helpHtml, titleArtHtml } from './help.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import * as PieceMotion from './piece-motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'small-world.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const RESULT_DELAY_MS = 1200;
const AUTO_MS = 700;
const TAP_GUARD_MS = 450; // 二度押しで、切り替わった欄の同じ所にあるボタンを押さないように待つ
const STAGE_NAMES = { pick: '組を選ぶ', conquer: '征服', redeploy: '再配置' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { count: [2, 3, 4, 5].includes(saved.count) ? saved.count : 3, level: saved.level == null ? 'normal' : normalizeLevel(saved.level), length: saved.length === 'short' ? 'short' : 'normal' };
    } catch {
        return { count: 3, level: 'normal', length: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.animateNext = false; // 前のゲームの盤との差も動かさない
        this.selected = -1;
        this.lastSeq = 0;
        this.pickShownAt = -1;
        this.cancelResult = null;
        this.cancelAuto = null;
        this.toastTimer = null;
        this.tapGuardUntil = 0; // これより前の、指やマウスの click は操作のボタンで受け付けない（performance.now の時刻）
        $('#symbols').innerHTML = symbolsSvg();
        $('#title-art').innerHTML = titleArtHtml();
        $('#help-body').innerHTML = helpHtml();
        this.board = new BoardView($('#map'), { onTap: (id) => this.tap(id) });
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'スモールワールド',
            game: 'small-world',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_DELAY_MS,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [{ key: 'length', label: '長さ', options: [{ value: 'normal', label: 'ふつう' }, { value: 'short', label: '短い' }] }, cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.render(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        // オンラインの再戦は同じコントローラーで始まるので、前の対局の結果の予約をここで戻す（戻さないと、2局目の結果の窓が出ない）
        this.cancelResult?.();
        this.cancelResult = null;
        this.hintCommand = null;
        // ヒント（と待った）はローカル対戦だけ
        document.querySelectorAll('#hint, #undo').forEach(el => { el.hidden = Boolean(controller.isOnline); });
        this.view = null;
        this.selected = -1;
        this.pickShownAt = -1;
        this.lastSeq = Infinity;      // 始めたときのイベントは見せない
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.board.setMap(getMap(controller.getView().players.length));
        this.render();
        this.board.resize();
        this.board.resetZoom();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: {} });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.cancelResult?.();
        this.cancelAuto?.();
        this.cancelResult = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    send(command) {
        this.hintCommand = null;
        if (!this.controller) return false;
        this.cancelAuto?.();
        return this.controller.send(command);
    }

    bindStatic() {
        $('#player-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-count]');
            if (!button) return;
            this.settings.count = Number(button.dataset.count);
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#length-choice').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-length]');
            if (!button) return;
            this.settings.length = button.dataset.length;
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderSetup();
        });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        // 結果を閉じて盤を見たあとの戻り口
        $('#result-open').addEventListener('click', () => this.showResult());
        $('#result-board').addEventListener('click', () => $('#result').close());
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-races').addEventListener('click', () => this.openRaces());
        $('#players').addEventListener('click', () => this.openRaces());
        $('#open-log').addEventListener('click', () => {
            const list = $('#log-list');
            list.innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
            $('#log').showModal();
            list.scrollTop = list.scrollHeight;
        });
        $('#zoom-in').addEventListener('click', () => this.board.zoomBy(1.6));
        $('#zoom-out').addEventListener('click', () => this.board.zoomBy(1 / 1.6));
        $('#zoom-fit').addEventListener('click', () => this.board.resetZoom());
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            // キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
            if (event.detail > 0 && performance.now() < this.tapGuardUntil) return;
            this.act(button.dataset.act);
        });
        $('#panel-head').addEventListener('click', (event) => {
            if (event.target.closest('[data-income]') && this.view?.income) this.toast(this.incomeText(this.view.income));
        });
        $('#races-body').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-pick]');
            if (!button) return;
            $('#races').close();
            this.send({ type: 'pick', index: Number(button.dataset.pick) });
        });
        $('#peace-list').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-peace]');
            if (!button) return;
            $('#peace').close();
            const seat = Number(button.dataset.peace);
            this.send(seat >= 0 ? { type: 'done', peace: seat } : { type: 'done' });
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.addEventListener('click', (event) => {
                // 窓の中の余白では閉じない。外側（背景）か閉じるボタンを押したときだけ閉じる
                const box = dialog.getBoundingClientRect();
                const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
                if ((event.target === dialog && outside) || event.target.closest('[data-close]')) dialog.close();
            });
        });
    }

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#length-choice button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.length === this.settings.length)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    // ---- 操作 ----

    isMine() {
        const v = this.view;
        return !!v && v.phase === 'play' && v.current === v.you;
    }

    tap(id) {
        if (!this.view) return;
        const v = this.view;
        // 選んでいる征服先をもう一度タップしたら、征服する
        if (id >= 0 && id === this.selected && this.isMine() && v.stage === 'conquer') {
            const target = conquestTargets(v).find(t => t.id === id);
            if (target && !target.final) {
                this.selected = -1;
                this.send({ type: 'conquer', region: id });
                return;
            }
        }
        this.selected = id === this.selected ? -1 : id;
        music.play(this.selected >= 0 ? 'select' : 'cancel');
        this.render();
    }

    act(action) {
        const id = this.selected;
        const v = this.view;
        switch (action) {
            case 'pick-open': this.openRaces(); return;
            case 'conquer': case 'dragon': case 'sorcery': case 'abandon':
                this.selected = -1;
                this.send({ type: action, region: id });
                return;
            case 'roll': case 'decline': case 'redeploy':
                this.send({ type: action });
                return;
            case 'place': case 'lift': case 'hero': case 'camp': case 'uncamp': case 'fort':
                // 配置の操作は出来事を出さないので、受け付けられたらここで鳴らす
                if (this.send({ type: action, region: id })) music.play(action === 'lift' || action === 'uncamp' ? 'cancel' : 'place');
                return;
            case 'done': {
                const options = peaceOptions(v);
                if (options.length) {
                    $('#peace-list').innerHTML = options.map(seat => `<button class="btn secondary" data-peace="${seat}">${escapeHtml(v.players[seat].name)}</button>`).join('')
                        + '<button class="btn secondary" data-peace="-1">結ばない</button>';
                    $('#peace').showModal();
                    return;
                }
                this.send({ type: 'done' });
                return;
            }
            case 'stout':
                this.send({ type: 'done', decline: true });
                return;
        }
    }

    // ---- 描画 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を何度送っても1回しか数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end') return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    render() {
        if (!this.controller) return;
        const v = this.controller.getView();
        this.recordLocalResult(v);
        const prev = this.view;
        this.view = v;
        if (prev && (prev.current !== v.current || prev.stage !== v.stage)) this.selected = -1;
        if (this.selected >= 0 && this.selected >= v.regions.length) this.selected = -1;
        // 番や段階が切り替わって、自分の操作になった直後は、ボタンの二度押しを受けない
        const turnKey = (view) => `${view.current}:${view.stage}:${view.step?.ghoul}`;
        if (this.isMine() && (!prev || turnKey(prev) !== turnKey(v))) this.tapGuardUntil = performance.now() + TAP_GUARD_MS;
        this.board.setMap(getMap(v.players.length));
        // 描き直す前に駒・点の位置を測り、描いたあとで前との差を動かす
        const before = this.animateNext ? PieceMotion.measure($('#screen-game')) : null;
        this.animateNext = true;
        this.renderBoard();
        this.renderStatus();
        this.renderFeed();
        // 終局のあとは、結果を閉じて盤を見ても開き直せる
        $('#result-open').hidden = v.phase !== 'end';
        $('#hint').hidden = Boolean(this.controller.isOnline) || v.phase === 'end';
        this.renderPlayers();
        PieceMotion.animate(before, $('#screen-game'));
        this.renderPanel();
        if (!this.isMine()) this.hintCommand = null;
        this.markHint();
        this.showEvents(v, prev);
        this.cancelAuto?.();
        if (this.isMine() && v.stage === 'pick' && this.pickShownAt !== v.commandCount && !document.querySelector('dialog[open]')) {
            this.pickShownAt = v.commandCount;
            this.openRaces();
        }
        // 征服でできることが残っていなければ、少し間を置いて再配置に移る
        // （まだ征服していなくて放棄できる間は、手持ちを増やせるので進めない）
        const mayAbandon = v.regions.some((_, i) => canAbandon(v, i));
        if (this.isMine() && v.stage === 'conquer' && !canDecline(v) && !canRoll(v) && !mayAbandon
            && conquestTargets(v).length === 0 && dragonTargets(v).length === 0 && sorceryTargets(v).length === 0) {
            // 盤の動きが終わってから移る
            this.cancelAuto = Motion.afterIdle(() => {
                if (this.view === v) this.send({ type: 'redeploy' });
            }, AUTO_MS);
        }
        if (v.phase === 'end' && !this.cancelResult) {
            this.cancelResult = Motion.afterIdle(() => this.showResult(), RESULT_DELAY_MS);
        }
    }

    renderBoard() {
        const v = this.view;
        const targets = new Map();
        if (this.isMine() && v.stage === 'conquer') {
            conquestTargets(v).forEach(t => targets.set(t.id, { label: t.final ? `${t.cost}` : `${t.need}`, kind: t.final ? 'dice' : 'go' }));
            dragonTargets(v).forEach(id => { if (!targets.has(id)) targets.set(id, { label: '1', kind: 'special' }); });
            sorceryTargets(v).forEach(id => targets.set(id, { label: '1', kind: 'special' }));
        }
        const recent = new Set(v.players.filter(p => p.id !== v.you).flatMap(p => p.lastConquered));
        this.board.render({ regions: v.regions, bands: v.bands, targets, selected: this.selected, recent });
    }

    renderStatus() {
        const v = this.view;
        let html;
        if (v.phase === 'end') {
            html = '<span class="who">終わり</span>';
        } else {
            const p = v.players[v.current];
            const me = v.current === v.you;
            const ghoul = v.step?.ghoul ? '（グール）' : '';
            html = `<span class="dot" style="--c:${PLAYER_COLORS[v.current]}"></span><span class="who${me ? ' me' : ''}">${me ? 'あなたの番' : `${escapeHtml(p.name)}の番`}</span>`
                + `<span class="what">${STAGE_NAMES[v.stage] ?? ''}${ghoul}</span>`;
        }
        html += `<span class="round">${Math.min(v.round, v.rounds)}<small>/${v.rounds}</small></span>`;
        $('#status').innerHTML = html;
    }

    // 地図の上に、直前の記録を 2 行
    renderFeed() {
        const el = $('#map-feed');
        if (el) el.innerHTML = this.view.logs.slice(-2).map(text => `<div>${escapeHtml(text)}</div>`).join('');
    }

    incomeText(income) {
        return `この番の収入 ${income.total}金\n${income.parts.map(p => `${p.label}${p.coins}`).join('・')}`;
    }

    renderPlayers() {
        const v = this.view;
        const el = $('#players');
        el.style.setProperty('--n', v.players.length);
        el.innerHTML = v.players.map(p => {
            const active = p.active ? RACES[p.active].name : '';
            const declined = p.declined.map(r => RACES[r].name).join('・');
            return `<div class="pl${p.id === v.current && v.phase === 'play' ? ' active' : ''}${v.winners.includes(p.id) ? ' win' : ''}" style="--c:${PLAYER_COLORS[p.id]}">
                <div class="pl-top"><span class="pl-name">${escapeHtml(p.name)}</span>${p.lastIncome ? `<span class="pl-last" title="前の番の収入">+${p.lastIncome.total}</span>` : ''}</div>
                <div class="pl-bottom"><span class="pl-coins" data-mk="coins-${p.id}" data-mv="${p.coins}">${coinIcon(12)}${p.coins}</span>${active ? `<span class="pl-race">${active}</span>` : ''}${declined ? `<span class="pl-dec">${declined}</span>` : ''}</div>
            </div>`;
        }).join('');
    }

    regionInfo(id) {
        const v = this.view;
        const info = getMap(v.players.length).regions[id];
        const r = v.regions[id];
        const parts = [TERRAINS[info.terrain].name + (info.special ? `・${SPECIALS[info.special].name}` : '')];
        if (r.race === 'lost') parts.push('失われた部族');
        else if (r.race) {
            const band = v.bands[r.race];
            parts.push(`${escapeHtml(v.players[band.seat].name)}の${band.declined ? `${RACES[r.race].name}（衰退）` : comboName(r.race, band.power)} ${r.count}体`);
        }
        const marks = [r.lair && '巣', r.fort && '砦', r.camps && `野営${r.camps}`, r.hero && '英雄', r.hole && '穴', r.dragon && '竜'].filter(Boolean);
        if (marks.length) parts.push(marks.join('・'));
        const water = info.terrain === 'sea' || info.terrain === 'lake';
        if (!water || r.race) parts.push(`守り ${defenseOf(v, id)}`);
        if (this.isMine() && v.stage === 'conquer' && v.acting && v.regions[id].race !== v.acting) {
            const t = conquestTargets(v).find(x => x.id === id);
            if (t) parts.push(t.final ? `あと${t.cost - readyHand(v)}をサイコロで` : `${t.need}体で征服`);
            else parts.push(this.whyNot(v, id));
        }
        return parts.join('　');
    }

    // 征服できない理由
    whyNot(v, id) {
        const block = attackBlock(v, v.acting, id);
        if (block) return block;
        const cost = conquestCost(v, v.acting, id);
        if (canRoll(v)) return `要 ${cost}（先にサイコロを振る）`;
        const short = cost - (v.step.roll ?? 0) - readyHand(v);
        return short > 0 ? `要 ${cost}（あと${short}体足りない）` : `要 ${cost}`;
    }

    renderPanel() {
        const v = this.view;
        const me = v.players[v.you];
        const head = $('#panel-head');
        const infoEl = $('#panel-info');
        const actions = [];
        const button = (act, label, cls = 'secondary', disabled = false) => actions.push(`<button class="btn ${cls}" data-act="${act}"${disabled ? ' disabled' : ''}>${label}</button>`);
        const mine = this.isMine();
        const id = this.selected;
        let headHtml;
        if (mine && v.stage !== 'pick' && v.acting) {
            const band = v.bands[v.acting];
            const name = band.declined ? `${RACES[v.acting].name}（衰退）` : comboName(v.acting, band.power);
            const hand = v.stage === 'conquer' ? readyHand(v) : band.hand;
            const roll = v.step.roll !== null && v.step.roll !== undefined ? `<span class="chip dice">${icon('dice')}+${v.step.roll}</span>` : '';
            headHtml = `<span class="race">${name}</span>${roll}<span class="hand">${tokenSvg(v.you, '', band.declined, 18)}手持ち <b>${hand}</b></span>`;
        } else if (me.active || me.declined.length) {
            const list = [me.active && comboName(me.active, v.bands[me.active].power), ...me.declined.map(r => `${RACES[r].name}（衰退）`)].filter(Boolean);
            headHtml = `<span class="race">${list.join('　')}</span><span class="hand">${coinIcon(16)}<b>${me.coins}</b></span>`;
        } else {
            headHtml = `<span class="race muted">まだ種族がない</span><span class="hand">${coinIcon(16)}<b>${me.coins}</b></span>`;
        }
        const income = mine && v.income ? `<button type="button" class="income-chip" data-income aria-label="この番の収入の内訳">収入+${v.income.total}</button>` : '';
        head.innerHTML = headHtml + income;
        infoEl.innerHTML = id >= 0 ? this.regionInfo(id) : mine ? this.hint() : '';

        if (mine && v.stage === 'pick') {
            button('pick-open', `${icon('banner')}組を選ぶ`, 'primary');
        } else if (mine && v.stage === 'conquer') {
            const target = conquestTargets(v).find(t => t.id === id);
            if (target) button('conquer', target.final ? `${icon('dice')}賭ける` : `征服 ${target.need}`, 'primary');
            if (dragonTargets(v).includes(id)) button('dragon', '竜で征服', 'primary');
            if (sorceryTargets(v).includes(id)) button('sorcery', '魔術で奪う', 'primary');
            if (id >= 0 && canAbandon(v, id)) button('abandon', '放棄');
            if (canRoll(v)) button('roll', `${icon('dice')}振る`, 'primary');
            if (canDecline(v)) button('decline', '衰退');
            button('redeploy', '征服を終える');
        } else if (mine && v.stage === 'redeploy') {
            const checks = id >= 0 ? redeployChecks(v, id) : null;
            if (checks) {
                actions.push(`<div class="stepper"><button class="icon-btn" data-act="lift" aria-label="減らす"${checks.lift ? '' : ' disabled'}>${icon('sub')}</button><b>${v.regions[id].count}</b><button class="icon-btn" data-act="place" aria-label="増やす"${checks.place ? '' : ' disabled'}>${icon('add')}</button></div>`);
                const power = v.bands[v.acting].power;
                if (!v.step.ghoul && power === 'heroic') button('hero', v.regions[id].hero ? '英雄を外す' : '英雄', 'secondary', !checks.hero);
                if (!v.step.ghoul && power === 'bivouacking') {
                    button('camp', '野営＋', 'secondary', !checks.camp);
                    button('uncamp', '野営−', 'secondary', !checks.uncamp);
                }
                if (!v.step.ghoul && power === 'fortified') button('fort', v.step.fortRegion === id ? '砦を外す' : '砦', 'secondary', !checks.fort);
            }
            if (canStoutDecline(v)) button('stout', '衰退して終える', 'secondary', !canFinishRedeploy(v));
            button('done', v.step.ghoul ? '次へ' : '番を終える', 'primary', !canFinishRedeploy(v));
        }
        $('#actions').innerHTML = actions.join('');
    }

    hint() {
        const v = this.view;
        if (v.stage === 'conquer') {
            if (canRoll(v)) return '征服の前にサイコロを振る';
            if (conquestTargets(v).length) return '光る領域を征服できる（数は置く部隊）';
            return v.regions.some((_, i) => canAbandon(v, i)) ? '征服先がない。放棄するか、征服を終える' : '';
        }
        if (v.stage === 'redeploy') {
            const band = v.bands[v.acting];
            return band.hand > 0 && regionsOf(v, v.acting).length ? `あと${band.hand}体を置く` : '自分の領域を選ぶと、部隊を置き直せる';
        }
        return '';
    }

    // ---- 種族の一覧 ----

    openRaces() {
        const v = this.view;
        if (!v) return;
        const me = v.players[v.you];
        const canPick = this.isMine() && v.stage === 'pick';
        const row = v.row.map((c, i) => {
            const tokens = RACES[c.race].tokens + POWERS[c.power].tokens;
            const best = this.hintCommand?.type === 'pick' && this.hintCommand.index === i ? ' recommended' : '';
            const pick = canPick ? `<button class="btn primary small${best}" data-pick="${i}"${i > me.coins ? ' disabled' : ''}>${i > me.coins ? 'コイン不足' : '選ぶ'}</button>` : '';
            return `<li class="combo">
                <div class="c-top"><span class="c-cost">${coinIcon(13)}${i}</span><b class="c-name">${comboName(c.race, c.power)}</b><span class="c-tok">${tokenSvg(v.you, tokens, false, 20)}</span>${c.coins ? `<span class="c-bonus">+${c.coins}${coinIcon(12)}</span>` : ''}${pick}</div>
                <div class="c-text"><span>${POWERS[c.power].name.replace(/の$/, '')}</span>${POWERS[c.power].text}</div>
                <div class="c-text"><span>${RACES[c.race].name}</span>${RACES[c.race].text}</div>
            </li>`;
        }).join('');
        const field = v.players.map(p => {
            const items = [p.active && { race: p.active, declined: false }, ...p.declined.map(r => ({ race: r, declined: true }))].filter(Boolean);
            if (!items.length) return '';
            return `<li class="combo"><div class="c-top"><span class="dot" style="--c:${PLAYER_COLORS[p.id]}"></span><b>${escapeHtml(p.name)}</b></div>${items.map(({ race, declined }) => {
                const band = v.bands[race];
                return `<div class="c-text"><span>${declined ? `${RACES[race].name}（衰退）` : comboName(race, band.power)}</span>${declined ? RACES[race].text : `${POWERS[band.power].text}。${RACES[race].text}`}</div>`;
            }).join('')}</li>`;
        }).join('');
        $('#races-body').innerHTML = `<ul class="combos">${row}</ul>${field ? `<h3>場の種族</h3><ul class="combos">${field}</ul>` : ''}`;
        $('#races-title').textContent = canPick ? '組を選ぶ' : '種族';
        $('#races').showModal();
    }

    // ---- 演出と結果 ----

    showEvents(v, prev) {
        const events = v.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = v.events.reduce((m, e) => Math.max(m, e.seq), this.lastSeq === Infinity ? 0 : this.lastSeq);
        if (prev) this.playSound(v, events, prev);
        const messages = [];
        events.forEach(e => {
            const name = e.seat === v.you ? (currentUser() || 'あなた') : v.players[e.seat]?.name;
            if (e.type === 'dice') {
                messages.push(e.berserk ? `${name}のサイコロ ${e.value}` : `${name}の援軍のサイコロ ${e.value}。${e.success ? '征服' : '届かず'}`);
            } else if (e.type === 'income' && e.seat === v.you) {
                messages.push(`+${e.coins}金（${e.parts.filter(p => p.coins).map(p => `${p.label}${p.coins}`).join('・')}）`);
            } else if (e.type === 'conquer' && e.seat !== v.you && e.from && e.from !== 'lost' && v.bands[e.from]?.seat === v.you) {
                const terrain = TERRAINS[getMap(v.players.length).regions[e.region].terrain].name;
                const spared = e.from === 'elves' && !v.bands[e.from].declined;
                messages.push(`${name}に${terrain}を取られた${spared ? '' : '（部隊 -1）'}`);
            } else if (e.type === 'decline' && e.seat !== v.you) {
                messages.push(`${name}の${RACES[e.race].name}が衰退`);
            }
        });
        if (messages.length) this.toast(messages.join('\n'));
    }

    // 新しい出来事から効果音を1つ鳴らす。自分の手はその音、相手の番が終わったら notify、自分の番になったら turn、終わりは勝ち負け
    playSound(v, events, prev) {
        if (events.length === 0) return;
        if (events.some(e => e.type === 'end')) return music.play(v.winners.includes(v.you) ? 'win' : 'lose');
        const mine = events.filter(e => e.seat === v.you && e.type !== 'turn');
        if (mine.some(e => e.type === 'dice')) return music.play('dice');
        if (mine.some(e => e.type === 'conquer' && e.from)) return music.play('capture');
        if (mine.some(e => e.type === 'income')) return music.play('gain');
        if (mine.length > 0) return music.play('place');
        const turn = events.findLast(e => e.type === 'turn');
        if (!turn) return;
        if (turn.seat === v.you) music.play('turn');
        else if (prev.current !== v.you) music.play('notify');
    }

    showResult() {
        const v = this.view;
        if (!v || v.phase !== 'end') return;
        const order = [...v.players].sort((a, b) => b.coins - a.coins || b.tokens - a.tokens);
        const youWin = v.winners.includes(v.you);
        $('#result-title').textContent = youWin ? (v.winners.length > 1 ? (v.winners.length === v.players.length ? '引き分け' : '同点で1位') : 'あなたの勝ち') : v.winners.length > 1 && v.winners.length === v.players.length ? '引き分け' : `${v.winners.map(i => v.players[i].name).join('・')}の勝ち`;
        const tied = v.players.filter(p => p.coins === order[0].coins).length > 1;
        $('#result-table').innerHTML = `${tied ? '<p class="note">コインが同じため、部隊の数で決定</p>' : ''}<table><thead><tr><th></th><th>コイン</th><th>部隊</th></tr></thead><tbody>${order.map(p => `
            <tr class="${v.winners.includes(p.id) ? 'win' : ''}${p.id === v.you ? ' you' : ''}"><th><span class="dot" style="--c:${PLAYER_COLORS[p.id]}"></span>${escapeHtml(p.name)}</th><td class="total">${p.coins}</td><td>${p.tokens}</td></tr>`).join('')}</tbody></table>${this.incomeHistory(v, order)}`;
        $('#result').showModal();
    }

    // 終局の内訳：何で稼いだかの合計と、番ごとの収入
    incomeHistory(v, order) {
        if (!order.some(p => p.history?.length)) return '';
        const sums = order.map(p => {
            const total = new Map();
            p.history.forEach(turn => turn.parts.forEach(part => total.set(part.label, (total.get(part.label) ?? 0) + part.coins)));
            return `<li><b>${escapeHtml(p.name)}</b>　${[...total].map(([label, coins]) => `${label}${coins}`).join('・')}</li>`;
        }).join('');
        const rounds = [...new Set(order.flatMap(p => p.history.map(t => t.round)))].sort((a, b) => a - b);
        const rows = rounds.map(round => `<tr><th>${round}</th>${order.map(p => `<td>${p.history.find(t => t.round === round)?.total ?? '−'}</td>`).join('')}</tr>`).join('');
        return `<ul class="income-sum">${sums}</ul>
            <table class="rounds"><thead><tr><th>番</th>${order.map(p => `<th>${escapeHtml(p.name)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
    }

    // ---- ヒント ----

    // おすすめの手を、地域を選んだ状態にして、押すボタンに印を付ける（画面だけ。記録には入れず、自分が動いたら消す）
    showHint() {
        const command = this.isMine() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        if (command.region !== undefined) this.selected = command.region;
        this.render();
        if (command.type === 'pick') {
            this.openRaces();
            $('#races-body .recommended')?.scrollIntoView({ block: 'nearest' });
            return;
        }
        const text = {
            conquer: '選んだ地域を征服する', dragon: '選んだ地域にドラゴンを送る', sorcery: '選んだ地域に魔術を使う', abandon: '選んだ地域を手放す',
            roll: 'サイコロで征服を試す', decline: '衰退する', redeploy: '征服を終えて、再配置に移る',
            place: '選んだ地域に部隊を足す', lift: '選んだ地域から部隊を戻す', hero: '選んだ地域に英雄を置く', camp: '選んだ地域に野営を置く',
            uncamp: '選んだ地域の野営を外す', fort: '選んだ地域に砦を建てる', done: command.decline ? '番を終えて衰退する' : '番を終える'
        }[command.type] ?? '';
        this.toast(`おすすめ：${text}`);
    }

    markHint() {
        const c = this.hintCommand;
        if (!c || c.type === 'pick') return;
        const act = c.type === 'done' && c.decline ? 'stout' : c.type;
        document.querySelector(`#actions [data-act="${act}"]`)?.classList.add('recommended');
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }
}
