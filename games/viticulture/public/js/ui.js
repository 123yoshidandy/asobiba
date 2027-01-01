/**
 * 画面（タイトル・ゲーム・選ぶ・手札とブドウ園・記録・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { CARDS, STRUCTURES, STRUCTURE, ACTIONS, WAKE_ROWS, MAMAS, PAPAS, DECK_NAME, vineValue, orderText, WIN_VP, isOldRules } from './cards.js';
import { SEASON_NAME, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, sym, titleArtHtml } from './art.js';
import { helpHtml } from './help.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { snapshot, animateDiff, flyIn } from './anim.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'viticulture.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
export const COLORS = ['#e8b23a', '#5b95e0', '#5fb35a', '#c07ae0', '#ee8640', '#e5e2da'];
const RESULT_DELAY_MS = 900;
const GUARD_MS = 450; // 選ぶ窓が次の選択に切り替わった直後の、二度押しを受け付けない間
const VP_FROM_NAME = { order: '注文', visitor: '訪問者', building: '建物', other: 'ほか' };

// 動きの目印：行動のマスは「行動:何番目」で置いた人の席、数と農園は欄ごとの何番目か
const SLOTS = {
    key: el => `${el.closest('[data-action]')?.dataset.action}:${[...el.parentElement.children].indexOf(el)}`,
    value: el => el.dataset.seat ?? ''
};
const AMOUNTS = '#players .chip > .c-stats, #players .chip > .c-workers, #me .me-top > *';
const amountKey = el => `${el.closest('.chip')?.dataset.seat ?? 'me'}:${[...el.parentElement.children].indexOf(el)}`;
const ESTATE = '#me .field, #me .cc, #me .st';
const ESTATE_MOTION = {
    key: el => `${el.className.split(' ')[0]}:${[...el.parentElement.children].indexOf(el)}:${[...el.parentElement.parentElement.children].indexOf(el.parentElement)}`,
    value: el => `${el.classList.contains('on')}|${el.querySelector('.f-vines')?.innerHTML ?? ''}|${el.classList.contains('harvested')}`
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [2, 3, 4, 5, 6].includes(saved.count) ? saved.count : 3,
            length: saved.length === 'short' ? 'short' : 'normal',
            level: saved.level ? normalizeLevel(saved.level) : 'normal'
        };
    } catch {
        return { count: 3, length: 'normal', level: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// ---- 部品の文字 ----

const vineShort = (card) => card.name.replace('・ブラン', '').slice(0, 4);
const valueBadges = (card) => `${card.red ? `<i class="vb r">${card.red}</i>` : ''}${card.white ? `<i class="vb w">${card.white}</i>` : ''}`;
const needsText = (card) => (card.needs.length ? card.needs.map(id => STRUCTURE[id].name).join('・') : '');
const ORDER_CLASS = { red: 'r', white: 'w', blush: 'b', sparkling: 's' };

function cardHtml(id) {
    const card = CARDS[id];
    if (card.deck === 'vine') {
        return `<div class="card vine-card"><div class="c-head">${valueBadges(card)}<b>${card.name}</b></div>
<div class="c-text">価値${vineValue(card)}${card.needs.length ? `・要るもの：${needsText(card)}` : ''}</div></div>`;
    }
    if (card.deck === 'order') {
        return `<div class="card order-card"><div class="c-head">${card.wines.map(w => `<i class="wb ${ORDER_CLASS[w.kind]}">${w.min}</i>`).join('')}<b>注文</b></div>
<div class="c-text">${orderText(card)} → ${card.vp}点${card.residual ? `・残りの収入+${card.residual}` : ''}</div></div>`;
    }
    return `<div class="card visitor-card ${card.deck}"><div class="c-head"><span class="season-tag ${card.deck}">${card.deck === 'summer' ? '夏' : '冬'}</span><b>${card.name}</b></div>
<ul class="c-opts">${card.options.map(o => `<li>${escapeHtml(o.label)}</li>`).join('')}</ul></div>`;
}

// 点の内訳（項目がないビューでは出さない）
function vpBreakdown(p) {
    if (!p.vpFrom) return '';
    const parts = Object.entries(VP_FROM_NAME).filter(([k]) => p.vpFrom[k]).map(([k, label]) => `${label}${p.vpFrom[k]}`);
    return parts.length ? `<small class="vp-from">${parts.join('・')}</small>` : '';
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.grandeMode = false;    // 大きいワーカーで置く
        this.decideKey = null;      // 開いている選択の id
        this.decideGuard = 0;       // これより前の押下は受け付けない（performance.now の時刻）
        this.armed = null;          // 1回押して、もう一度で決まる操作
        this.dismissedKey = null;   // 盤面を見るために閉じた選択の id
        this.resultTimer = null;
        $('#symbols').innerHTML = symbolsSvg();
        $('#title-art').innerHTML = titleArtHtml();
        $('#help-body').innerHTML = helpHtml();
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ヴィティカルチャー',
            game: 'viticulture',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 650,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [{ key: 'length', label: '長さ', options: [{ value: 'normal', label: 'ふつう' }, { value: 'short', label: '短い' }] }, cpuLevelSetting()],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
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
        this.begin(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで来る。前の対局の結果の予約・窓を残さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultClosed = false;
        this.controller = controller;
        this.view = null;
        this.hintCommand = null;
        this.grandeMode = false;
        this.decideKey = null;
        this.dismissedKey = null;
        this.armed = null;
        this.decideGuard = 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.render();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, length } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: length === 'short' ? { short: true } : {} });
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
        this.resultClosed = false;
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    send(command) {
        if (!this.controller) return false;
        const before = this.view?.players[this.view.you];
        const wasOver = this.view?.season === 'end';
        this.hintCommand = null;
        this.sending = true;
        let ok = false;
        try {
            ok = this.controller.send(command);
        } finally {
            this.sending = false;
        }
        if (ok) this.playSent(command, before, wasOver);
        return ok;
    }

    // ---- 効果音 ----

    // 自分が送った操作の音（1つの操作に1つ）。点やお金が増えたら gain、お金を払ったら pay
    playSent(command, before, wasOver) {
        const view = this.view;
        if (view.season === 'end') {
            if (!wasOver) music.play(view.winners.includes(view.you) ? 'win' : 'lose');
            return;
        }
        const me = view.players[view.you];
        if (before && (me.vp > before.vp || me.lira > before.lira)) return music.play('gain');
        if (before && me.lira < before.lira) return music.play('pay');
        music.play(command.type === 'place' || command.type === 'choose' ? 'place' : 'select');
    }

    // ほかの人が動いたときの音。自分が操作する番になったら turn、終わりは勝ち負け（CPU の手ごとには鳴らさない）
    playUpdate(prev) {
        const view = this.view;
        if (view.season === 'end') {
            if (prev.season !== 'end') music.play(view.winners.includes(view.you) ? 'win' : 'lose');
            return;
        }
        if (view.actors.includes(view.you) && !prev.actors.includes(prev.you)) music.play('turn');
    }

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        if (command.type === 'place') this.grandeMode = !!command.grande;
        if (command.type === 'choose') this.dismissedKey = null;
        this.render();
        const text = { place: '印の付いた場所に置く', wake: '印の付いた起きる時間', pass: 'パス', choose: '印の付いたもの' }[command.type] ?? '';
        this.toast(`おすすめ：${text}`);
    }

    // おすすめの手のボタンに印を付ける（選ぶダイアログのボタンは描き直さないので、前の印を外してから）
    markHint() {
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const c = this.hintCommand;
        if (!c) return;
        const selector = {
            place: `[data-action="${c.action}"]`, wake: `[data-row="${c.row}"]`, pass: '[data-act="pass"]', choose: `#decide-body [data-index="${c.index}"]`
        }[c.type];
        if (selector) document.querySelectorAll(selector).forEach(el => el.classList.add('recommended'));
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
        // 結果の窓を閉じたら（盤を見る・戻る操作）、操作の欄に「結果」と「もう一度」を出す
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            if (!this.controller || $('#result').open || !(this.view?.season === 'end')) return;
            this.resultClosed = true;
            this.renderActions(this.view);
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-log').addEventListener('click', () => this.showLog());

        // ダイアログは外側のタップと「閉じる」で閉じる（終わりの画面は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        // 選ぶダイアログを閉じたら、盤面を見る扱いにする（選択は消さない。下の「選ぶ」で開き直す）
        $('#decide').addEventListener('close', () => {
            if ($('#decide').open) return;
            if (this.decideKey !== null) this.dismissedKey = this.decideKey;
            this.decideKey = null;
            if (this.view) this.renderActions(this.view);
        });
        $('#decide-body').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-index]');
            if (!button || !this.view?.pending) return;
            // キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
            if (event.detail > 0 && performance.now() < this.decideGuard) return;
            const key = this.decideKey;
            this.decideKey = null;
            $('#decide').close();
            this.dismissedKey = null;
            if (!this.send({ type: 'choose', index: Number(button.dataset.index) })) this.decideKey = key;
        });

        $('#board').addEventListener('click', (event) => {
            const row = event.target.closest('[data-row]');
            if (row) {
                this.armed = null;
                this.send({ type: 'wake', row: Number(row.dataset.row) });
                return;
            }
            const tile = event.target.closest('[data-action]');
            if (tile) this.tapAction(tile.dataset.action);
        });
        $('#players').addEventListener('click', (event) => {
            const chip = event.target.closest('[data-seat]');
            if (chip) this.showPlayer(Number(chip.dataset.seat));
        });
        $('#me').addEventListener('click', (event) => {
            if (event.target.closest('[data-act="hand"]')) this.showHand();
            else if (this.view) this.showPlayer(this.view.you);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || !this.view) return;
            const act = button.dataset.act;
            if (act === 'pass') return this.tapPass(event.detail);
            this.armed = null;
            if (act === 'grande') {
                this.grandeMode = !this.grandeMode;
                music.play(this.grandeMode ? 'select' : 'cancel');
                this.render();
            } else if (act === 'decide') {
                this.dismissedKey = null;
                this.render();
            } else if (act === 'hand') {
                this.render();
                this.showHand();
            }
        });
    }

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#length-choice button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.length === this.settings.length)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    // 行動の場所をタップしたとき：ふつうの人で置けなければ大きいワーカーで置く
    tapAction(action) {
        const view = this.view;
        if (!view) return;
        const legal = view.placements;
        const normal = legal.some(p => p.action === action && !p.grande);
        const grande = legal.some(p => p.action === action && p.grande);
        let useGrande = this.grandeMode ? grande : !normal && grande;
        if (this.grandeMode && !grande && normal) useGrande = false;
        // 自分で選んでいないのに大きいワーカーを使う所は、2回押して決める
        const key = `${action}:${view.commandCount}`;
        if (useGrande && !this.grandeMode && this.armed !== key) {
            this.armed = key;
            this.toast('大きいワーカーで置きます。もう一度押すと決定');
            return this.render();
        }
        if (this.armed) {
            this.armed = null;
            this.render();
        }
        if (this.send({ type: 'place', action, grande: useGrande }) && useGrande) this.grandeMode = false;
    }

    // ワーカーが残るパスは、2回押して決める
    tapPass(detail = 0) {
        const view = this.view;
        const key = `pass:${view.commandCount}`;
        if (this.workersLeft(view.players[view.you]) > 0 && this.armed !== key) {
            this.armed = key;
            this.passGuardUntil = performance.now() + GUARD_MS; // 二度押しで、確かめを飛ばさない
            return this.render();
        }
        if (this.armed === key && detail > 0 && performance.now() < this.passGuardUntil) return;
        this.armed = null;
        this.send({ type: 'pass' });
    }

    workersLeft(p) {
        return p.available + (p.grandeFree ? 1 : 0);
    }

    // ---- 描く ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        // 手が進んだときだけ、描き直す前の画面を測って、描いたあとに差を動かす
        const moved = Boolean(prev) && view.commandCount !== prev.commandCount;
        const before = moved ? this.captureMotion() : null;
        this.view = view;
        $('#hint').hidden = Boolean(this.controller.isOnline); // ヒントはローカル対戦だけ
        if (prev && view.logCount !== prev.logCount) this.hintCommand = null;
        if (prev && !this.sending) this.playUpdate(prev);
        const me = view.players[view.you];
        if (!me.grandeFree) this.grandeMode = false;
        $('#status').innerHTML = this.statusHtml(view);
        this.renderPlayers(view);
        const mine = view.logs.findLastIndex(line => line.startsWith(`${me.name}：`));
        const since = view.logs.slice(mine + 1);
        const recent = (since.length ? since : view.logs).slice(-2);
        $('#ticker').innerHTML = recent.map(line => `<div>${escapeHtml(line.replace(/^── /, ''))}</div>`).join('');
        this.renderBoard(view);
        $('#me').innerHTML = this.estateHtml(me, { mine: true });
        this.renderActions(view);
        this.renderDecide(view);
        this.markHint();
        if ($('#log').open) this.renderLog();
        if (moved) this.animateMotion(view, before);
        if (view.season === 'end') this.recordLocalResult(view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        // 結果の画面は、最後の手の動きが終わってから出す
        if (view.season === 'end' && !this.resultTimer && !$('#result').open) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    statusHtml(view) {
        if (view.season === 'end') return '<b>終わり</b>';
        const when = view.year ? `${view.year}年目・${SEASON_NAME[view.season]}` : '準備';
        const actor = view.actors[0];
        let who = '';
        if (actor === view.you) who = '<b class="you">あなたの番</b>';
        else if (actor !== undefined) who = `${escapeHtml(view.players[actor].name)}の番`;
        return `<span class="when">${when}${view.winVp < WIN_VP ? `・${view.winVp}点まで` : ''}</span>${who}`;
    }

    // ---- 動き（描き直しの前後の差） ----

    // 描き直す前：行動のマスに置いた人・各プレイヤーの数・自分の農園（畑・貯蔵・建物）
    captureMotion() {
        return {
            slots: snapshot($('#board'), '.slot', SLOTS),
            amounts: snapshot(document, AMOUNTS, { key: amountKey }),
            estate: snapshot(document, ESTATE, ESTATE_MOTION)
        };
    }

    // 描いたあと：置いたワーカーはその人の欄から飛ばし、数の変化を目立たせ、農園の変わったところははねて出す
    animateMotion(view, before) {
        animateDiff(before.slots, $('#board'), '.slot', {
            ...SLOTS,
            enter: null,
            change: (el) => {
                if (el.dataset.seat !== undefined) flyIn(el, $(`#players .chip[data-seat="${el.dataset.seat}"]`));
            }
        });
        animateDiff(before.amounts, document, AMOUNTS, { key: amountKey });
        animateDiff(before.estate, document, ESTATE, {
            ...ESTATE_MOTION,
            enter: null,
            change: (el) => {
                if (el.classList.contains('field')) Motion.pulse(el, { duration: 380, scale: 1.06 });
                else if (el.classList.contains('on')) Motion.popIn(el, { duration: 320 });
            }
        });
    }

    renderPlayers(view) {
        $('#players').innerHTML = view.players.map(p => {
            const active = view.actors.includes(p.id);
            const total = p.workers + p.temp;
            return `<button class="chip${active ? ' active' : ''}${p.id === view.you ? ' mine' : ''}${p.passed && (view.season === 'summer' || view.season === 'winter') ? ' passed' : ''}" data-seat="${p.id}" style="--c:${COLORS[p.id]}">
<span class="c-name">${escapeHtml(p.name)}</span>
<span class="c-stats">${sym('s-star')}<b>${p.vp}</b>${sym('s-coin')}${p.lira}</span>
<span class="c-workers">${sym('s-worker')}${p.available}/${total}${p.grandeFree ? sym('s-grande', 'g') : ''}</span>
</button>`;
        }).join('');
    }

    renderBoard(view) {
        const board = $('#board');
        if (view.season === 'spring') {
            board.innerHTML = this.wakeHtml(view);
            return;
        }
        const season = ['winter', 'yearEnd', 'end'].includes(view.season) ? 'winter' : 'summer';
        const me = view.players[view.you];
        const myTurn = view.placements.length > 0;
        const tiles = ACTIONS.filter(a => a.season === season).map(a => this.tileHtml(view, a, myTurn));
        if (me.structures.includes('yoke')) {
            const legal = view.placements.some(p => p.action === 'yoke');
            const used = isOldRules(view.rules) ? me.yokeUsed === season : me.yokeUsed !== null;
            tiles.push(`<button class="tile yoke${legal ? ' legal' : ''}${myTurn && !legal ? ' dim' : ''}" data-action="yoke">
<span class="t-name">くびき</span><span class="t-text">ブドウを抜くか、畑を1つ収穫（自分だけ）</span>
<span class="slots"><span class="slot${used ? ' on' : ''}" style="--c:${COLORS[view.you]}">${used ? sym('s-worker') : ''}</span></span></button>`);
        }
        board.innerHTML = `<div class="board-head ${season}">${season === 'summer' ? '夏' : '冬'}の行動${this.grandeMode ? '<span class="gm">大きいワーカーで置く</span>' : ''}</div><div class="tiles">${tiles.join('')}</div>`;
    }

    tileHtml(view, action, myTurn) {
        const space = view.spaces[action.id] ?? { slots: [], extra: [] };
        const legal = view.placements.some(p => p.action === action.id && (this.grandeMode ? p.grande : true));
        const slot = (seat, i) => `<span class="slot${i === 0 && action.bonusText ? ' bonus' : ''}${seat !== null ? ' on' : ''}"${seat !== null ? ` data-seat="${seat}"` : ''} style="--c:${seat !== null ? COLORS[seat] : 'transparent'}">${seat !== null ? sym('s-worker') : i === 0 && action.bonusText ? '★' : ''}</span>`;
        const placed = action.open ? space.extra.map(seat => `<span class="slot on" data-seat="${seat}" style="--c:${COLORS[seat]}">${sym('s-worker')}</span>`).join('') : space.slots.map(slot).join('');
        const extra = action.open ? '' : space.extra.map(seat => `<span class="slot on grande" data-seat="${seat}" style="--c:${COLORS[seat]}">${sym('s-grande')}</span>`).join('');
        // 大きいワーカーでしか置けない所
        const big = !this.grandeMode && legal && !view.placements.some(p => p.action === action.id && !p.grande);
        const armed = this.armed === `${action.id}:${view.commandCount}`;
        return `<button class="tile ${action.season}${legal ? ' legal' : ''}${myTurn && !legal ? ' dim' : ''}${armed ? ' armed' : ''}" data-action="${action.id}">
<span class="t-name">${action.name}${big ? sym('s-grande', 'g') : ''}</span>
<span class="t-text">${action.text}${action.bonusText ? `<em>★${action.bonusText}</em>` : ''}</span>
<span class="slots">${placed}${extra}</span></button>`;
    }

    wakeHtml(view) {
        const myTurn = view.actors[0] === view.you && !view.pending;
        const rows = WAKE_ROWS.map((row, i) => {
            const seat = view.wakeTaken[i];
            const free = seat === null;
            return `<button class="wake${free && myTurn ? ' legal' : ''}${!free ? ' taken' : ''}" data-row="${i}" ${free && myTurn ? '' : 'disabled'}>
<span class="w-num">${i + 1}</span><span class="w-label">${row.label}</span>
<span class="w-who">${free ? '' : `<span class="slot on" style="--c:${COLORS[seat]}">${sym('s-worker')}</span>${escapeHtml(view.players[seat].name)}`}</span></button>`;
        });
        return `<div class="board-head spring">春：起床時間<span class="sub">上ほど先に動ける</span></div><div class="wakes">${rows.join('')}</div>`;
    }

    // ブドウ園（畑・ブドウ・ワイン・建物）。mine：自分の画面の下に出す形
    estateHtml(p, { mine = false } = {}) {
        const total = p.workers + p.temp;
        const top = `<div class="me-top">
<span class="stat">${sym('s-star')}<b>${p.vp}</b>点</span>
<span class="stat">${sym('s-coin')}<b>${p.lira}</b>リラ</span>
<span class="stat" title="残りの収入">収入<b>${p.residual}</b></span>
<span class="stat">${sym('s-worker')}<b>${p.available}</b>/${total}${p.grandeFree ? sym('s-grande', 'g') : `<span class="g-used">${sym('s-grande', 'g')}</span>`}</span>
${mine ? `<button class="hand-btn" data-act="hand">手札<b>${p.handCount}</b></button>` : ''}</div>`;
        const fields = `<div class="fields">${p.fields.map(f => {
            const sum = f.vines.reduce((s, id) => s + vineValue(CARDS[id]), 0);
            return `<div class="field${f.sold ? ' sold' : ''}${f.harvested ? ' harvested' : ''}">
<div class="f-head"><span>畑${f.max}</span><span class="f-sum">${f.sold ? '売却' : `${sum}/${f.max}`}</span></div>
<div class="f-vines">${f.vines.map(id => (f.vines.length > 2 ? `<span class="vine badge">${valueBadges(CARDS[id])}</span>` : `<span class="vine">${valueBadges(CARDS[id])}${vineShort(CARDS[id])}</span>`)).join('')}</div></div>`;
        }).join('')}</div>`;
        const cap = p.structures.includes('large') ? 9 : p.structures.includes('medium') ? 6 : 3;
        const rows = [
            ['赤ブドウ', 'gr', p.crush.red, 1, 9],
            ['白ブドウ', 'gw', p.crush.white, 1, 9],
            ['赤ワイン', 'wr', p.cellar.red, 1, cap],
            ['白ワイン', 'ww', p.cellar.white, 1, cap],
            ['ブラッシュ', 'wb', p.cellar.blush, 4, cap],
            ['スパーク', 'ws', p.cellar.sparkling, 7, cap]
        ];
        const grid = `<div class="cellar">${rows.map(([label, cls, list, lo, hi]) => `<span class="cl">${label}</span>${Array.from({ length: 9 }, (_, i) => {
            const v = i + 1;
            const off = v < lo || v > hi;
            return `<i class="cc ${cls}${list.includes(v) ? ' on' : ''}${off ? ' off' : ''}">${v}</i>`;
        }).join('')}`).join('')}</div>`;
        const structs = `<div class="structs">${STRUCTURES.map(s => `<span class="st${p.structures.includes(s.id) ? ' on' : ''}">${s.name}</span>`).join('')}</div>`;
        return `${top}${fields}${grid}${structs}`;
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    renderActions(view) {
        // 終局の盤を見ている間は、「結果」と「もう一度」を出す
        if (this.view?.season !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const el = $('#actions');
        const me = view.players[view.you];
        const hand = `<button class="btn ghost small" data-act="hand">手札 ${me.handCount}</button>`;
        let main = '';
        if (view.season === 'end') {
            main = '<span class="hint">終わりました</span>';
        } else if (view.pending?.seat === view.you) {
            main = `<button class="btn primary" data-act="decide">選ぶ</button>`;
        } else if (view.placements.length) {
            main = `${me.grandeFree ? `<button class="btn ${this.grandeMode ? 'primary' : 'ghost'} small" data-act="grande" aria-pressed="${this.grandeMode}">${sym('s-grande')}大きいワーカー</button>` : ''}
<button class="btn secondary" data-act="pass">${this.armed === `pass:${view.commandCount}` ? `もう一度押してパス（残り${this.workersLeft(me)}人）` : 'パス'}</button>`;
        } else if (view.season === 'spring' && view.actors[0] === view.you) {
            main = '<span class="hint">起床時間の段を選んでください</span>';
        } else if (view.pending) {
            main = `<span class="hint">${escapeHtml(view.players[view.pending.seat].name)}：${escapeHtml(view.pending.title)}</span>`;
        } else {
            main = '<span class="hint">待っています…</span>';
        }
        el.innerHTML = `${hand}<div class="act-main">${main}</div>`;
    }

    renderDecide(view) {
        const dialog = $('#decide');
        const pending = view.pending;
        if (!pending || pending.seat !== view.you || view.season === 'end') {
            if (dialog.open) {
                this.decideKey = null;
                dialog.close();
            }
            return;
        }
        if (this.dismissedKey === pending.id) return;
        if (dialog.open && this.decideKey === pending.id) return;
        this.decideKey = pending.id;
        this.decideGuard = performance.now() + GUARD_MS;
        $('#decide-title').textContent = pending.title;
        $('#decide-body').innerHTML = pending.options.map((o, i) => {
            if (pending.handler === 'visitor' && o.card !== undefined) return `<button class="opt card-opt" data-index="${i}">${cardHtml(o.card)}</button>`;
            if (pending.handler === 'discardCard') return `<button class="opt card-opt" data-index="${i}">${cardHtml(o.card)}</button>`;
            return `<button class="opt${o.skip ? ' skip' : ''}" data-index="${i}">${escapeHtml(o.label)}</button>`;
        }).join('');
        if (!dialog.open) dialog.showModal();
        $('#decide-body').scrollTop = 0;
    }

    // ---- ダイアログ ----

    showHand() {
        const view = this.view;
        if (!view) return;
        const me = view.players[view.you];
        const order = ['vine', 'order', 'summer', 'winter'];
        const ids = [...me.hand].sort((a, b) => order.indexOf(CARDS[a].deck) - order.indexOf(CARDS[b].deck) || a - b);
        $('#cards-title').textContent = `手札（${ids.length}枚）`;
        $('#cards-body').innerHTML = ids.length ? ids.map(cardHtml).join('') : '<p class="empty">手札はありません</p>';
        $('#cards').showModal();
    }

    showPlayer(seat) {
        const view = this.view;
        if (!view) return;
        const p = view.players[seat];
        $('#cards-title').textContent = p.name;
        const counts = Object.entries(p.handCounts).map(([deck, k]) => `${DECK_NAME[deck]}${k}`).join('・');
        const mama = MAMAS[p.mama];
        const papa = PAPAS[p.papa];
        $('#cards-body').innerHTML = `<div class="estate">${this.estateHtml(p)}</div>
<p class="p-info">手札 ${p.handCount}枚（${counts}）<br>起床 ${p.wake !== null ? p.wake + 1 : '—'}・ママ${mama.name}・パパ${papa.name}</p>
${seat === view.you && p.hand.length ? p.hand.map(cardHtml).join('') : ''}`;
        $('#cards').showModal();
    }

    renderLog() {
        $('#log-list').innerHTML = (this.view?.logs ?? []).map(line => `<li class="${line.startsWith('──') ? 'sep' : ''}">${escapeHtml(line.replace(/^── /, ''))}</li>`).join('');
    }

    showLog() {
        if (!this.view) return;
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。ひとり用は勝ち負けがないので、回数だけ
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !controller.game) return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: view.players.length === 1 ? null : outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    showResult() {
        if (this.resultClosed) return; // 閉じて盤を見ている間は、開き直さない
        const view = this.view;
        if (!view) return;
        this.recordLocalResult(view);
        const wineTotal = (p) => Object.values(p.cellar).flat().reduce((s, v) => s + v, 0);
        const ranked = [...view.players].sort((a, b) => b.vp - a.vp || b.lira - a.lira || wineTotal(b) - wineTotal(a));
        const won = view.winners.includes(view.you);
        $('#result-title').textContent = view.winners.length > 1 && view.winners.length === view.players.length ? '引き分け' : won ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        $('#result-table').innerHTML = `<table><tr><th></th><th>名前</th><th>点</th><th>リラ</th><th>ワイン</th></tr>${ranked.map((p, i) => `<tr class="${view.winners.includes(p.id) ? 'win' : ''}">
<td>${i + 1}</td><td><span class="dot" style="--c:${COLORS[p.id]}"></span>${escapeHtml(p.name)}${vpBreakdown(p)}</td><td>${p.vp}</td><td>${p.lira}</td><td>${wineTotal(p)}</td></tr>`).join('')}</table>
${ranked.length > 1 && ranked[0].vp === ranked[1].vp ? '<p class="result-year">同点は、リラ→ワインの合計→ブドウの合計で決着</p>' : ''}<p class="result-year">${view.year}年目で終わり</p>`;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
