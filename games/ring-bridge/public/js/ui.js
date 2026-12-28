/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る。盤の描き方と押したときの動きは board-view.js。終局のあとは review-kit で手順を見返せる
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { REASON_TEXT, BOARD_CHOICES, SWAP_CHOICES, COLOR_NAMES } from './rules.js';
import * as Board from './board-view.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'ring-bridge.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
// 黒が先に置く（交換すると持ち主が入れ替わる）
const ORDER_NAME = ['', COLOR_NAMES[1], COLOR_NAMES[2]];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : 'cpu',
        level: normalizeLevel(saved.level),
        color: [1, 2].includes(saved.color) ? saved.color : 1,
        board: BOARD_CHOICES.includes(saved.board) ? saved.board : BOARD_CHOICES[0],
        swap: SWAP_CHOICES.includes(saved.swap) ? saved.swap : SWAP_CHOICES[0]
    };
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hint = null;       // ヒントの手（画面だけ。記録には入れない）
        this.pick = null;       // 盤で選んでいるもの（board-view.js が決める）
        this.view = null;
        this.lastSeq = 0;
        this.fresh = false;     // 直前の手を動かして見せるか
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['state', 'current', 'phase', 'ply', 'lastMove', 'winner', 'firstSeat'] });
        this.online = new NetplayLobby({
            title: Board.TITLE,
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 750,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'board', label: '盤の大きさ', options: [{ value: '5', label: '一辺5' }, { value: '6', label: '一辺6' }] },
                { key: 'swap', label: '交換の決まり', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
                clockSetting(FISCHER_PRESETS),
                cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindStatic();
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        $('#title-art').innerHTML = Board.titleArt();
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
                onUpdate: () => this.onControllerUpdate(),
                onError: (message) => this.onControllerError(message)
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        // ヒントは、手が進んだら消す
        this.hint = null;
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカルの CPU 戦の結果を、ログインしている人の記録に送る（オンラインはサーバーが記録する）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const outcome = view.winner === null ? 'draw' : view.winner === view.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    hotseat(view) {
        return !this.controller?.isOnline && view.players.every(p => !p.isCPU);
    }

    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.fresh = false;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.review.reset();
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    clearTransient() {
        this.hint = null;
        this.pick = null;
        this.resultTimer?.();
        this.resultTimer = null;
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, board, swap } = this.settings;
        const players = mode === 'two'
            ? [{ name: '先手', isCPU: false }, { name: '後手', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), board, swap } });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める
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
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        const choose = (selector, key, parse = (v) => v) => $(selector)?.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#mode', 'mode');
        choose('#cpu-level', 'level');
        choose('#color', 'color', Number);
        choose('#shape', 'board');
        choose('#swap', 'swap');
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (this.controller?.isOnline) {
                $('#result').close();
                this.online.rematch();
                return;
            }
            this.playAgain();
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // 終局のあとの見返しの ‹ ›
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        for (const selector of ['#board', '#supply']) {
            $(selector).addEventListener('click', (event) => {
                const target = event.target.closest('[data-act]');
                if (target) this.onBoard(target.dataset);
            });
        }
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    onBoard(data) {
        if (!this.myTurn()) return;
        const result = Board.onTap(this.view, this.pick, data);
        if (!result) return;
        if (result.command) {
            this.hint = null;
            this.pick = null;
            this.controller?.send(result.command);
            return;
        }
        if (result.error) {
            music.play('error');
            this.toast(result.error);
        } else {
            music.play('select');
            this.hint = null;
        }
        this.pick = result.pick ?? null;
        this.render();
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.pick = null;
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, board, swap } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#shape', board);
        mark('#swap', swap);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    renderHelp() {
        $('#help-body').innerHTML = `${Board.helpHtml()}
            <h3 data-tab="操作">操作</h3>
            <p>空いているマスを押すと石の予定地が出ます。同じマスをもう一度押すか「ここに置く」で置きます。電球で、おすすめの手を出せます。矢印で1手戻せます（CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <p><b>CPU の強さ</b>：やさしいは、ほぼでたらめに打ちます。ふつうは、少しだけ試し打ちをして選び、迷います。つよいは、何千回も試し打ちをして選びます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        if (!this.myTurn() || prev?.ply !== view.ply) this.pick = null;
        this.review.record(view);
        this.playEvents(view, prev);
        const active = !view.over && this.myTurn();
        this.renderPlayers(view);
        this.renderGuide(view);
        const shown = this.review.apply(view);   // 見返しの間は、過去の局面
        Board.render({ board: $('#board'), view: shown, active, pick: this.pick, hint: view.over ? null : this.hint, fresh: this.fresh });
        $('#supply').innerHTML = Board.supplyHtml(shown, this.pick, active, this.hint);
        this.fresh = false;
        $('#undo').disabled = !view.canUndo;
        $('#undo').hidden = Boolean(this.controller.isOnline);
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
        // 終局のあとの見返し
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#guide').innerHTML = `<span class="msg">${reviewLabel(review)}</span>`;
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)));
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.render();
    }

    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // 先手は1、後手は2
    colorOf(view, seat) {
        return seat === view.firstSeat ? 1 : 2;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const named = view.players.some(p => p.isCPU) || Boolean(this.controller?.isOnline);
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const color = this.colorOf(view, seat);
            const name = `<span class="name">${mine ? 'あなた・' : ''}${escapeHtml(named ? view.players[seat].name : ORDER_NAME[color])}</span>`;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                <span class="detail">${name}<span class="stock">${Board.stockText(view, color)}</span></span></div>`;
        }).join('');
    }

    renderGuide(view) {
        const el = $('#guide');
        if (view.over) {
            el.innerHTML = '';
            return;
        }
        let text;
        if (this.myTurn()) text = Board.guideText(view, this.pick);
        else {
            const who = view.players[view.current];
            text = who.isCPU ? 'CPU が考えています' : `${escapeHtml(who.name)}の番です`;
        }
        el.innerHTML = `<span class="msg">${text}</span>`;
    }

    // ---- 出来事の演出と音 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        const twoPlayers = this.hotseat(view);
        if (Motion.enabled()) {
            this.fresh = true;
            Motion.hold(360);
        }
        const last = fresh.at(-1);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        } else if (!twoPlayers && last.seat !== view.you && this.myTurn()) music.play('turn');
        else music.play(last.command?.type === 'swap' ? 'capture' : 'place');
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const title = v.winner === null ? '引き分け'
            : this.hotseat(v) ? `${ORDER_NAME[this.colorOf(v, v.winner)]}の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        const reason = REASON_TEXT[v.reason] ?? '';
        $('#result-text').innerHTML = `<small>${reason}</small>`;
        $('#result').showModal();
    }

    // ---- ヒント ----

    showHint() {
        if (!this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.applyHint(this.controller?.hint?.());
    }

    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hint = command;
        this.pick = Board.hintPick(this.view, command) ?? null;
        music.play('select');
        this.render();
        return this.toast(`おすすめ：${Board.commandText(this.view, command)}`);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'ring-bridge', notify: () => music.play('notify') });
