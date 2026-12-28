/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る。盤の描き方と押したときの動きは board-view.js
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './cpu-player.js';
import Game from './game.js';
import { VARIANT, normalizeVariant, COLOR_NAME, REASON_TEXT, MAX_TURNS } from './rules.js';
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

const SETTINGS_KEY = 'ring-five.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const LIMIT_WARN_TURNS = 20;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : 'cpu',
        level: normalizeLevel(saved.level),
        color: [1, 2].includes(saved.color) ? saved.color : 1,
        variant: normalizeVariant(saved.variant)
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
                ...(VARIANT ? [{ key: 'variant', label: VARIANT.label, options: VARIANT.options.map(([value, label]) => ({ value, label })) }] : []),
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
        const { mode, level, color, variant } = this.settings;
        const players = mode === 'two'
            ? [{ name: COLOR_NAME[1], isCPU: false }, { name: COLOR_NAME[2], isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), ...(VARIANT ? { variant } : {}) } });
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
        choose('#variant', 'variant');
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
        ['#board', '#tray'].forEach(selector => $(selector)?.addEventListener('click', (event) => {
            // 輪を動かして5つ並ぶと、同じ点を押すだけでその輪を取り除くので、直後の2回目の押しは捨てる（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.sentAt < 400) return;
            const target = event.target.closest('[data-act]');
            if (target) this.onBoard(target.dataset);
        }));
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    onBoard(data) {
        if (!this.myTurn() || this.review.apply(this.view).ply !== this.view.ply) return;
        const result = Board.onTap(this.view, this.pick, data);
        if (!result) return;
        if (result.command) {
            this.hint = null;
            this.pick = null;
            this.sentAt = performance.now();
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
        const { mode, level, color, variant } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#variant', variant);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    renderHelp() {
        $('#help-body').innerHTML = `${Board.helpHtml()}
            <h3 data-tab="操作">操作</h3>
            <p>画面の上の案内が、今することを知らせます。電球で、おすすめの手を出せます。矢印で、1手戻せます（CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしい・ふつう・つよいの3つ。やさしいは、ほぼでたらめに打ちますが、すぐ勝てるときは勝ちます。ふつうは、ときどき見落とします。</p>`;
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
            board: $('#board'), tray: $('#tray'), view: shown, active: !frozen && this.myTurn(),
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
        if (this.myTurn()) text = Board.guideText(view, this.pick);
        else {
            const who = view.players[view.current];
            text = who.isCPU ? 'CPU が考えています' : `${escapeHtml(who.name)}の番です`;
        }
        const warns = [];
        if (view.repeat >= 2) warns.push('同じ局面が2回目（もう1回で引き分け）');
        if (view.movesLeft !== null && view.movesLeft <= LIMIT_WARN_TURNS) warns.push(`あと${view.movesLeft}番で引き分け`);
        el.innerHTML = `<span class="step-badge">${Board.STEP_NAMES[view.step]}</span><span class="msg">${text}</span>${warns.map(w => `<span class="warn">${w}</span>`).join('')}`;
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
        const reason = v.reason === 'repeat' ? '同じ局面が3回出ました'
            : v.reason === 'limit' ? `${MAX_TURNS}番で決着がつきませんでした` : REASON_TEXT[v.reason] ?? '';
        const score = Board.resultScore(v);
        const marks = score ? [1, 2].map((c, i) => `<span class="score">${Board.pieceIcon(c)}${score[i]}</span>`).join('') : '';
        $('#result-text').innerHTML = `${marks}<small>${reason}</small>`;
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

export default withClockUI(UI, { game: 'ring-five', notify: () => music.play('notify') });
