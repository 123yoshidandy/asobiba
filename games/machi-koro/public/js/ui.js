/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { ESTABLISHMENTS, ESTABLISHMENT_ORDER, LANDMARKS, LANDMARK_ORDER, COLOR_NAMES, rollText } from './cards.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { symbolsSvg, cardHtml, chipHtml, landmarkHtml, artSvg, coinHtml, dieHtml, icon } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const TAP_GUARD_MS = 400;
const SETTINGS_KEY = 'machi-koro.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const RESULT_DELAY_MS = 900;
const FLOAT_MS = 1100;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [2, 3, 4].includes(saved.count) ? saved.count : 3,
            level: saved.level === undefined ? 'normal' : normalizeLevel(saved.level)
        };
    } catch {
        return { count: 3, level: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const cardInfo = (key) => ESTABLISHMENTS[key] ?? LANDMARKS[key];

// 自分の前の手より後の相手の手（多くても max 行）。自分の名前が出る行は、ほかの行に押し出されないようにする
function sinceMine(logs, me, max) {
    const mineAt = me ? logs.findLastIndex(text => ['が', 'は', '：'].some(mark => text.startsWith(me + mark))) : -1;
    return logs.slice(mineAt + 1)
        .map((text, i) => ({ text, i, about: !!me && text.includes(me) }))
        .sort((a, b) => b.about - a.about || b.i - a.i)
        .slice(0, Math.max(1, max))
        .sort((a, b) => a.i - b.i)
        .map(line => line.text);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.openedPrompt = null;   // 自動で開いた選択（テレビ局・ビジネスセンター）。閉じても同じ選択では開き直さない
        this.tradePick = { take: null, give: null };
        this.resultTimer = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '街コロ',
            game: 'machi-koro',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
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
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        this.renderTitleArt();
        this.renderHelp();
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
            // 保存が壊れていたら消して、タイトルに戻る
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
        this.hint = null;
        this.view = null;
        this.openedPrompt = null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.render();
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
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('#fx').innerHTML = '';
    }

    bindStatic() {
        $('#player-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-count]');
            if (!button) return;
            this.settings.count = Number(button.dataset.count);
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
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.winner === null) return;
            this.lookedAt = this.controller;
            this.renderEndActions();
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#status').addEventListener('click', () => this.showLog());

        // ダイアログは外側のタップと「閉じる」で閉じる（終わりの画面は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#market').addEventListener('click', (event) => {
            const card = event.target.closest('[data-card]');
            if (card) this.showCardDetail(card.dataset.card);
        });
        $('#me').addEventListener('click', (event) => {
            const card = event.target.closest('[data-card]');
            if (card) this.showCardDetail(card.dataset.card);
        });
        $('#opponents').addEventListener('click', (event) => {
            const chip = event.target.closest('[data-player]');
            if (chip) this.showPlayerDetail(Number(chip.dataset.player));
        });
        $('#player-detail-body').addEventListener('click', (event) => {
            const card = event.target.closest('[data-card]');
            if (card) this.showCardDetail(card.dataset.card, { readOnly: true });
        });
        $('#card-detail-buttons').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button) return;
            $('#card-detail').close();
            if (button.dataset.build) this.send({ type: 'build', card: button.dataset.build });
        });
        $('#tv-players').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-player]');
            if (!button || !this.myTurn('tv')) return;
            $('#tv').close();
            this.send({ type: 'tv', target: Number(button.dataset.player) });
        });
        $('#trade').addEventListener('click', (event) => {
            const pick = event.target.closest('[data-pick]');
            if (!pick) return;
            const [side, value] = [pick.dataset.side, pick.dataset.pick];
            music.play(this.tradePick[side] === value ? 'cancel' : 'select');
            this.tradePick[side] = this.tradePick[side] === value ? null : value;
            this.renderTrade();
        });
        $('#trade-ok').addEventListener('click', () => {
            const { take, give } = this.tradePick;
            if (!take || !give || !this.myTurn('trade')) return;
            const [target, card] = take.split(':');
            $('#trade').close();
            this.send({ type: 'trade', give, target: Number(target), take: card });
        });
        $('#trade-skip').addEventListener('click', () => {
            $('#trade').close();
            if (this.myTurn('trade')) this.send({ type: 'skipTrade' });
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'hint') return this.showHint();
            // 振ったあとの「このまま」などの場所に次のボタンが出るので、2回目の押しは捨てる（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.sentAt < TAP_GUARD_MS) return;
            this.act(button.dataset.act);
        });
    }

    send(command) {
        this.hint = null;
        this.sentAt = performance.now();
        this.controller?.send(command);
    }

    myTurn(phase) {
        const v = this.view;
        return !!v && v.current === v.you && v.winner === null && (!phase || v.phase === phase);
    }

    act(action) {
        switch (action) {
            case 'roll1': return this.send({ type: 'roll', dice: 1 });
            case 'roll2': return this.send({ type: 'roll', dice: 2 });
            case 'reroll': return this.send({ type: 'reroll' });
            case 'keep': return this.send({ type: 'keep' });
            case 'pass': return this.send({ type: 'pass' });
            case 'tv': return this.openTv();
            case 'trade': return this.openTrade();
        }
    }

    // ---- タイトル ----

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    renderTitleArt() {
        const keys = ['wheat', 'ranch', 'bakery', 'cafe', 'apple'];
        $('#title-art').innerHTML = keys.map((key, i) => `<div class="fan" style="--i:${i - 2}">${cardHtml(key)}</div>`).join('');
    }

    renderHelp() {
        $('#help-cards').innerHTML = ESTABLISHMENT_ORDER.map(key => {
            const c = ESTABLISHMENTS[key];
            return `<li>${chipHtml(key, 1)}<div><strong>${c.name}</strong><span class="meta">${COLOR_NAMES[c.color]}・目 ${rollText(key)}・${c.cost}コイン・${c.count}枚</span><br>${c.text}</div></li>`;
        }).join('');
        $('#help-landmarks').innerHTML = LANDMARK_ORDER.map(key => {
            const l = LANDMARKS[key];
            return `<li><div class="chip landmark-chip">${artSvg(key)}</div><div><strong>${l.name}</strong><span class="meta">${l.cost}コイン</span><br>${l.text}</div></li>`;
        }).join('');
        renderHelpPictures($('#help'));
    }

    // ---- ゲーム画面 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。
    recordLocalResult(winners) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.recordedController === controller) return;
        this.recordedController = controller;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(winners, controller.humanSeat, controller.game.players.length)
        });
    }

    render() {
        if (!this.controller) return;
        const prev = this.view;
        const view = this.controller.getView();
        this.view = view;
        this.renderOpponents(view);
        this.renderStatus(view);
        this.renderMarket(view);
        this.renderMe(view);
        this.renderActions(view);
        this.playEvents(view, prev);
        this.updatePrompts(view);
        if ($('#log').open) this.renderLog();
        if (view.winner !== null) this.recordLocalResult([view.winner]);
        if (view.winner !== null && !$('#result').open && !this.resultTimer) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    renderOpponents(view) {
        $('#opponents').dataset.count = String(view.players.length - 1);
        $('#opponents').innerHTML = view.players.filter(p => p.id !== view.you).map(p => `
            <button class="opponent ${p.id === view.current && view.winner === null ? 'current' : ''}" data-player="${p.id}">
                <span class="op-name">${escapeHtml(p.name)}</span>
                <span class="op-coins" data-coins="${p.id}">${coinHtml(p.coins)}</span>
                <span class="op-lms">${LANDMARK_ORDER.map(k => `<i class="${p.landmarks[k] ? 'on' : ''}"></i>`).join('')}</span>
            </button>`).join('');
    }

    renderStatus(view) {
        const dice = view.dice.length ? view.dice.map(dieHtml).join('') : '';
        const pays = this.payLines(view);
        // 出目とコインの行はダイスと支払いの欄で分かるので、建てた・交換したなどの行だけを出す
        const acts = view.logs.filter(text => !/振り直し|ゾロ目|番から|：[0-9＋＝]+$|コイン$/.test(text));
        const max = Math.min(2, view.players.length - 1);
        const since = sinceMine(acts, view.players[view.you]?.name, pays ? 1 : max);
        const lines = (since.length || pays ? since : view.logs.slice(-1)).map(text => `<span>${escapeHtml(text)}</span>`).join('');
        // 支払いが2件以上のときは、支払いだけで2行を使う
        const body = !pays ? `<span class="last since">${lines}</span>`
            : max > 1 && lines && pays.split('class="pay-line').length === 2 ? `<span class="last since"><span>${pays}</span>${lines}</span>`
                : `<span class="last pays">${pays}</span>`;
        $('#status').innerHTML = `<span class="dice">${dice}</span>${body}${icon('log')}`;
    }

    // 直前に振った目で、だれのどの店にコインが動いたか（次に振るまで残す）。自分が出入りしたものを先に出す
    payLines(view) {
        const start = view.events.findLastIndex(e => e.type === 'roll');
        if (start < 0) return '';
        const mine = (e) => e.to === view.you || e.from === view.you;
        const name = (seat) => `<span class="pay-name">${seat === view.you ? 'あなた' : escapeHtml(view.players[seat].name)}</span>`;
        return view.events.slice(start)
            .filter(e => e.type === 'pay' && e.amount > 0)
            .sort((a, b) => mine(b) - mine(a))
            .map(e => {
                const tone = e.to === view.you ? ' gain' : e.from === view.you ? ' loss' : '';
                const coins = e.from === null ? `+${e.amount}` : `${name(e.from)}から${e.amount}`;
                return `<span class="pay-line${tone}">${name(e.to)}の${ESTABLISHMENTS[e.card].name} ${coins}</span>`;
            })
            .join(' ');
    }

    renderMarket(view) {
        const can = new Set(view.buildable);
        $('#market').innerHTML = ESTABLISHMENT_ORDER.map(key => cardHtml(key, {
            stock: view.supply[key],
            cls: [can.has(key) ? 'can' : '', view.supply[key] ? '' : 'soldout'].join(' ')
        })).join('');
    }

    // 直前に振った目で、自分の施設のうち働いたもの
    hitCards(view, seat) {
        const events = view.events;
        const start = events.findLastIndex(e => e.type === 'roll');
        if (start < 0 || !view.dice.length) return new Set();
        return new Set(events.slice(start).filter(e => e.type === 'pay' && e.to === seat).map(e => e.card));
    }

    renderMe(view) {
        const me = view.players[view.you];
        const can = new Set(view.buildable);
        $('#my-landmarks').innerHTML = LANDMARK_ORDER.map(key => landmarkHtml(key, me.landmarks[key], { cls: can.has(key) ? 'can' : '' })).join('');
        const hits = this.hitCards(view, view.you);
        $('#my-cards').innerHTML = ESTABLISHMENT_ORDER.filter(k => me.cards[k]).map(k => chipHtml(k, me.cards[k]).replace('class="chip ', `class="chip ${hits.has(k) ? 'hit ' : ''}`)).join('');
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.winner === null) {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions(view) {
        if (this.renderEndActions()) return;
        const me = view.players[view.you];
        const coins = `<div class="my-coins" data-coins="${view.you}">${coinHtml(me.coins, 'big')}</div>`;
        let buttons = '';
        if (view.winner !== null) {
            buttons = '';
        } else if (view.current !== view.you) {
            buttons = `<span class="waiting">${escapeHtml(view.players[view.current].name)}の番</span>`;
        } else if (view.phase === 'roll') {
            buttons = view.canRollTwo
                ? `<button class="btn primary" data-act="roll1">${dieHtml(1)}1個</button><button class="btn primary" data-act="roll2">${dieHtml(1)}${dieHtml(1)}2個</button>`
                : `<button class="btn primary wide" data-act="roll1">${dieHtml(1)}振る</button>`;
        } else if (view.phase === 'reroll') {
            buttons = '<button class="btn secondary" data-act="reroll">振り直す</button><button class="btn primary" data-act="keep">このまま</button>';
        } else if (view.phase === 'tv') {
            buttons = '<button class="btn primary wide" data-act="tv">テレビ局</button>';
        } else if (view.phase === 'trade') {
            buttons = '<button class="btn primary wide" data-act="trade">ビジネスセンター</button>';
        } else if (view.phase === 'build') {
            buttons = `<button class="btn ghost wide" data-act="pass">${view.buildable.length ? '建てない' : '建てられないので次へ'}</button>`;
        }
        // ヒントのボタン（自分の番だけ）
        // ヒントはローカル対戦だけ
        const hint = this.myTurn() && !this.controller?.isOnline ? '<button type="button" id="hint" class="icon-btn" data-act="hint" aria-label="ヒント" title="おすすめの手"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></svg></button>' : '';
        $('#actions').innerHTML = `${coins}${hint}<div class="act-buttons">${buttons}</div>`;
        this.renderHint(view);
    }

    // おすすめの手を示す。テレビ局とビジネスセンターは、開いて相手や取り替えを選んでおく
    showHint() {
        if (!this.myTurn()) return;
        const command = this.controller?.isOnline ? null : this.controller?.suggest();
        if (!command) return;
        music.play('select');
        this.hint = { at: `${this.view.turn}:${this.view.phase}:${this.view.logCount}`, command };
        if (command.type === 'trade') {
            this.tradePick = { give: command.give, take: `${command.target}:${command.take}` };
            this.openTrade();
        } else if (command.type === 'tv') this.openTv();
        this.render();
    }

    renderHint(view) {
        const c = this.hint?.at === `${view.turn}:${view.phase}:${view.logCount}` && this.myTurn() ? this.hint.command : null;
        if (!c) {
            this.hint = null;
            return;
        }
        const act = { roll: `roll${c.dice}`, reroll: 'reroll', keep: 'keep', pass: 'pass', tv: 'tv', trade: 'trade', skipTrade: 'trade' }[c.type];
        if (act) $(`#actions [data-act="${act}"]`)?.classList.add('suggested');
        if (c.type === 'build') $(`#market [data-card="${c.card}"], #my-landmarks [data-card="${c.card}"]`)?.classList.add('suggested');
        if (c.type === 'tv') $(`#tv-players [data-player="${c.target}"]`)?.classList.add('suggested');
        if (c.type === 'trade') $('#trade-ok')?.classList.add('suggested');
        if (c.type === 'skipTrade') $('#trade-skip')?.classList.add('suggested');
    }

    // テレビ局とビジネスセンターは、その選択になったら一度だけ自動で開く
    updatePrompts(view) {
        const key = this.myTurn() && (view.phase === 'tv' || view.phase === 'trade') ? `${view.turn}:${view.phase}` : null;
        if (!key) {
            if ($('#tv').open) $('#tv').close();
            if ($('#trade').open) $('#trade').close();
            return;
        }
        if (this.openedPrompt === key) return;
        this.openedPrompt = key;
        if (view.phase === 'tv') this.openTv();
        else {
            this.tradePick = { take: null, give: null };
            this.openTrade();
        }
    }

    openTv() {
        const v = this.view;
        $('#tv-players').innerHTML = v.tvTargets.map(id => {
            const p = v.players[id];
            return `<button class="pick" data-player="${id}"><span>${escapeHtml(p.name)}</span>${coinHtml(p.coins)}</button>`;
        }).join('');
        if (!$('#tv').open) $('#tv').showModal();
    }

    openTrade() {
        this.renderTrade();
        if (!$('#trade').open) $('#trade').showModal();
    }

    renderTrade() {
        const v = this.view;
        if (!v) return;
        const tradeable = (p) => ESTABLISHMENT_ORDER.filter(k => p.cards[k] && ESTABLISHMENTS[k].color !== 'purple');
        const pickChip = (side, value, key, count) => `<button class="pick-chip ${this.tradePick[side] === value ? 'picked' : ''}" data-side="${side}" data-pick="${value}" aria-label="${ESTABLISHMENTS[key].name}">${chipHtml(key, count)}</button>`;
        $('#trade-take').innerHTML = v.players.filter(p => p.id !== v.you).map(p => `
            <div class="trade-row"><span class="trade-owner">${escapeHtml(p.name)}</span>
            <div class="trade-chips">${tradeable(p).map(k => pickChip('take', `${p.id}:${k}`, k, p.cards[k])).join('')}</div></div>`).join('');
        const me = v.players[v.you];
        $('#trade-give').innerHTML = `<div class="trade-chips">${tradeable(me).map(k => pickChip('give', k, k, me.cards[k])).join('')}</div>`;
        $('#trade-ok').disabled = !(this.tradePick.take && this.tradePick.give);
    }

    // ---- 説明のシート ----

    showCardDetail(key, { readOnly = false } = {}) {
        music.play('select');
        const v = this.view;
        if (!v) return;
        const info = cardInfo(key);
        const isLandmark = !!LANDMARKS[key];
        const art = isLandmark ? `<div class="landmark-big">${artSvg(key)}</div>` : cardHtml(key, { stock: v.supply[key], cls: 'big' });
        const meta = isLandmark ? `${info.cost}コイン` : `${COLOR_NAMES[info.color]}・目 ${rollText(key)}・${info.cost}コイン・残り${v.supply[key]}`;
        const canBuild = !readOnly && v.buildable.includes(key);
        const reason = readOnly || canBuild || v.winner !== null ? '' : this.buildBlock(v, key);
        $('#card-detail-body').innerHTML = `${art}<h2 tabindex="-1" autofocus>${info.name}</h2><p class="meta">${meta}</p><p>${info.text}</p>${reason ? `<p class="build-block">${reason}</p>` : ''}`;
        $('#card-detail-buttons').innerHTML = canBuild
            ? `<button class="btn primary" data-build="${key}">建てる</button><button class="btn secondary">閉じる</button>`
            : '<button class="btn secondary">閉じる</button>';
        if ($('#player-detail').open) $('#player-detail').close();
        $('#card-detail').showModal();
    }

    // 建てるボタンが出ないわけ
    buildBlock(v, key) {
        const me = v.players[v.you];
        if (!me) return '';
        if (LANDMARKS[key]) {
            if (me.landmarks[key]) return 'もう完成しています';
        } else {
            if (v.supply[key] <= 0) return '売り切れです';
            if (ESTABLISHMENTS[key].color === 'purple' && me.cards[key]) return 'もう持っています（紫は同じものを1つまで）';
        }
        const short = cardInfo(key).cost - me.coins;
        if (short > 0) return `コインがあと${short}足りません`;
        return '建てられるのは、自分の番でコインを受け取ったあとです';
    }

    showPlayerDetail(seat) {
        const p = this.view.players[seat];
        $('#player-detail-name').innerHTML = `${escapeHtml(p.name)}${coinHtml(p.coins)}`;
        $('#player-detail-body').innerHTML = `
            <div class="landmarks">${LANDMARK_ORDER.map(k => landmarkHtml(k, p.landmarks[k])).join('')}</div>
            <div class="chips">${ESTABLISHMENT_ORDER.filter(k => p.cards[k]).map(k => chipHtml(k, p.cards[k])).join('')}</div>`;
        $('#player-detail').showModal();
    }

    showLog() {
        if (!this.view) return;
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        $('#log-list').innerHTML = this.view.logs.slice(-120).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const v = this.view;
        if (!v || v.winner === null) return;
        const winner = v.players[v.winner];
        $('#result-title').textContent = v.winner === v.you ? 'あなたの勝ち' : `${winner.name}の勝ち`;
        $('#result-reason').textContent = `${v.winner === v.you ? 'あなた' : winner.name}がランドマーク4つを最初に完成させました`;
        const ranked = [...v.players].sort((a, b) => (b.id === v.winner) - (a.id === v.winner) || (b.built - a.built) || (b.coins - a.coins));
        $('#result-list').innerHTML = ranked.map(p => `
            <li class="${p.id === v.you ? 'you' : ''}"><span class="name">${escapeHtml(p.name)}</span>
            <span class="op-lms">${LANDMARK_ORDER.map(k => `<i class="${p.landmarks[k] ? 'on' : ''}"></i>`).join('')}</span>${coinHtml(p.coins)}</li>`).join('');
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('#result').showModal();
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        if (!prev || !fresh.length) return;
        this.playSound(view, fresh);
        const notices = []; // 1回の更新で重なる知らせは、まとめて出す（後の知らせで消えないように）
        const deltas = new Map();
        const add = (seat, amount) => deltas.set(seat, (deltas.get(seat) ?? 0) + amount);
        fresh.forEach(e => {
            if (e.type === 'pay' && e.amount > 0) {
                add(e.to, e.amount);
                if (e.from !== null) add(e.from, -e.amount);
            }
            if (e.type === 'build') {
                add(e.seat, -e.cost);
                const el = e.landmark && e.seat === view.you ? $(`#my-landmarks [data-card="${e.card}"]`) : $(`#market [data-card="${e.card}"]`);
                el?.classList.add('bought');
                // カードが買われた動き（.bought .6s）が終わるまで、CPU の手を待たせる
                Motion.hold(600);
                if (e.landmark && e.seat !== view.you) {
                    notices.push(`${view.players[e.seat].name}が${LANDMARKS[e.card].name}を完成（あと${LANDMARK_ORDER.length - view.players[e.seat].built}）`);
                }
            }
            if (e.type === 'trade') notices.push(`${view.players[e.seat].name}：${ESTABLISHMENTS[e.give].name} ⇄ ${view.players[e.target].name}の${ESTABLISHMENTS[e.take].name}`);
            if (e.type === 'turn' && e.again) notices.push(`ゾロ目：${view.players[e.seat].name}がもう1回`);
        });
        if (notices.length) this.toast(notices.join('　'));
        if (fresh.some(e => e.type === 'roll')) {
            $('#status .dice')?.classList.add('rolled');
            // サイコロが転がる動き（.roll .45s）が終わるまで、CPU の手を待たせる
            Motion.hold(450);
        }
        deltas.forEach((amount, seat) => { if (amount) this.floatText(seat, amount); });
    }

    // 1つの更新に1つの音。自分の手はサイコロ・建てる・交換、ほかの人の手は notify（自分にコインが入れば gain）、自分の番になったら turn
    playSound(view, fresh) {
        const win = fresh.find(e => e.type === 'win');
        if (win) return music.play(win.seat === view.you ? 'win' : 'lose');
        const mine = fresh.filter(e => e.seat === view.you).map(e => e.type);
        if (mine.includes('roll')) return music.play('dice');
        if (mine.includes('build') || mine.includes('trade')) return music.play('place');
        if (fresh.some(e => e.type === 'turn' && e.seat === view.you)) return music.play('turn');
        const income = fresh.filter(e => e.type === 'pay').reduce((sum, e) => sum + (e.to === view.you ? e.amount : 0) - (e.from === view.you ? e.amount : 0), 0);
        if (income > 0) return music.play('gain');
        if (income < 0) return music.play('pay');
        if (fresh.some(e => e.seat !== undefined && e.seat !== view.you)) music.play('notify');
    }

    floatText(seat, amount) {
        const target = $(`[data-coins="${seat}"]`);
        if (!target) return;
        const rect = target.getBoundingClientRect();
        const el = document.createElement('div');
        el.className = `float ${amount > 0 ? 'plus' : 'minus'}`;
        el.textContent = amount > 0 ? `+${amount}` : `−${-amount}`;
        el.style.left = `${rect.left + rect.width / 2}px`;
        el.style.top = `${rect.top}px`;
        $('#fx').appendChild(el);
        setTimeout(() => el.remove(), reduceMotion() ? 600 : FLOAT_MS);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
