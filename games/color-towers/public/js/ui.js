/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る。盤の描き方と押したときの動きは board-view.js
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './cpu-player.js';
import Game from './game.js';
import { COLOR_NAME, REASON_TEXT, MATCH_CHOICES } from './rules.js';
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

const SETTINGS_KEY = 'color-towers.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
// 駒を動かしたマスの、二度押しの2回目を受け付けない時間（2人で1台だと、同じマスが相手の押し出しになる）
const TAP_GUARD_MS = 400;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : 'cpu',
        level: normalizeLevel(saved.level),
        color: [1, 2].includes(saved.color) ? saved.color : 1,
        match: MATCH_CHOICES.includes(saved.match) ? saved.match : 1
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
        this.review = createReview({ fields: ['state', 'current', 'lastMove', 'ply', 'step', 'legal'] });
        this.fresh = false;     // 直前の手を動かして見せるか
        this.resultTimer = null;
        this.resultShown = false;
        this.online = new NetplayLobby({
            title: Board.TITLE,
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 750,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'match', label: '勝負', options: [{ value: '1', label: '1回勝負' }, { value: '3', label: '3点先取' }] },
                clockSetting(FISCHER_PRESETS), cpuLevelSetting()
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
        // ヒントを出している間は、今の場面のおすすめに出し直す
        if (this.hint) {
            this.hint = null;
            let now = true;
            this.controller?.requestHint?.((command) => {
                this.hint = command;
                if (!now) this.render();
            });
            now = false;
        }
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
        this.review.reset();
        this.fresh = false;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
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
        const { mode, level, color, match } = this.settings;
        const players = mode === 'two'
            ? [{ name: COLOR_NAME[1], isCPU: false }, { name: COLOR_NAME[2], isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), match } });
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
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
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
        choose('#match', 'match', Number);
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
        $('#board').addEventListener('click', (event) => {
            const target = event.target.closest('[data-act]');
            if (target) this.onBoard(target.dataset, event.detail);
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // detail は click の回数（読み上げ・キーボードの操作は 0）
    onBoard(data, detail = 0) {
        if (!this.myTurn() || this.review.apply(this.view).ply !== this.view.ply) return;
        if (detail > 0 && this.placed?.pt === data.pt && performance.now() < this.placed.until) return;
        const result = Board.onTap(this.view, this.pick, data);
        if (!result) return;
        if (result.command) {
            this.hint = null;
            this.pick = null;
            this.placed = data.pt === undefined ? null : { pt: data.pt, until: performance.now() + TAP_GUARD_MS };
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
        const { mode, level, color, match } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#match', match);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    renderHelp() {
        $('#help-body').innerHTML = `${Board.helpHtml()}
            <h3 data-tab="操作">操作</h3>
            <p>画面の上の案内が、動かす塔の色と印を知らせます。光るマスを押すと、その塔が進みます。最初の手は、塔を押してから行き先を押します。電球で、おすすめの手を出せます。矢印で、1手戻せます（CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます。</p>
            <p><b>CPU の強さ</b>：やさしいは、ほぼでたらめに打ちます。ふつうは、少し先だけを読んで、迷います。つよいは、何手も先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        if (!this.myTurn() || prev?.ply !== view.ply) this.pick = null;
        this.playEvents(view, prev);
        const shown = this.review.apply(view);
        const frozen = shown.ply !== view.ply || view.over;
        this.renderPlayers(shown);
        this.renderGuide(shown);
        Board.render({
            board: $('#board'), view: shown, active: !frozen && this.myTurn(), flip: this.flipped(shown),
            pick: this.pick, hint: frozen ? null : this.hint, fresh: this.fresh
        });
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
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#guide').textContent = reviewLabel(review);
    }

    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)));
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hint = null;
        this.render();
    }

    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // 自分の側を手前に。白の席で遊ぶときは、盤を180度回して描く（2人で1台のときは回さない）
    flipped(view) {
        return !this.hotseat(view) && view.you !== null && this.colorOf(view, view.you) === 2;
    }

    colorOf(view, seat) {
        return seat === view.firstSeat ? 1 : 2;
    }

    renderPlayers(view) {
        const named = view.players.some(p => p.isCPU) || Boolean(this.controller?.isOnline);
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const color = this.colorOf(view, seat);
            const name = named ? `<span class="name">${mine ? 'あなた・' : ''}${escapeHtml(view.players[seat].name)}</span>` : `<span class="name">${COLOR_NAME[color]}</span>`;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${Board.pieceIcon(color)}
                <span class="detail">${name}<span class="stock">${Board.stockText(view, color)}</span></span></div>`;
        }).join('');
    }

    renderGuide(view) {
        const el = $('#guide');
        if (view.over || !view.step) {
            el.innerHTML = '';
            return;
        }
        let text;
        if (this.myTurn()) text = Board.guideText(view, this.pick, this.flipped(view));
        else {
            const who = view.players[view.current];
            text = who.isCPU ? 'CPU が考えています' : `${escapeHtml(who.name)}の番です`;
        }
        el.innerHTML = `<span class="step-badge">${Board.STEP_NAMES[view.step]}</span><span class="msg">${text}</span>`;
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
        else music.play('place');
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const title = v.winner === null ? '引き分け'
            : this.hotseat(v) ? `${COLOR_NAME[this.colorOf(v, v.winner)]}の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        const reason = REASON_TEXT[v.reason] ?? '';
        $('#result-text').innerHTML = `<small>${reason}</small>`;
        // 観戦している人には「もう一度」を出さない
        $('#again').hidden = Boolean(this.controller?.lobby?.spectator);
        $('#result').showModal();
    }

    // ---- ヒント ----

    showHint() {
        if (!this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.controller?.requestHint?.((command) => this.applyHint(command));
    }

    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hint = command;
        this.pick = Board.hintPick(this.view, command);
        music.play('select');
        this.render();
        return this.toast(`おすすめ：${Board.commandText(this.view, command, this.flipped(this.view))}`);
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

export default withClockUI(UI, { game: 'color-towers', notify: () => music.play('notify') });
