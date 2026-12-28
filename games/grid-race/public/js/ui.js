/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る。コースの描き方と押したときの動きは board-view.js（記録の見返しは置かない）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { createSeed } from './random.js';
import { LENGTH_CHOICES } from './rules.js';
import * as Board from './board-view.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'grid-race.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const REASON_TEXT = { goal: 'ゴールしました', limit: '80手で決まらず、ゴールに近い順です' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        count: [1, 2, 3, 4].includes(saved.count) ? saved.count : 2,
        mode: ['cpu', 'all'].includes(saved.mode) ? saved.mode : 'cpu',
        level: normalizeLevel(saved.level),
        length: LENGTH_CHOICES.includes(saved.length) ? saved.length : 'standard'
    };
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hint = null;       // ヒントの手（画面だけ。記録には入れない）
        this.pick = null;       // 盤で選んでいるもの（board-view.js が決める）
        this.view = null;
        this.review = createReview({ fields: ['cars', 'current', 'phase', 'round', 'ply', 'legal', 'lastMove'] });   // 終局のあとの見返し
        this.lastSeq = 0;
        this.fresh = false;     // 直前の手を動かして見せるか
        this.resultTimer = null;
        this.resultShown = false;
        this.online = new NetplayLobby({
            title: Board.TITLE,
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 750,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                { key: 'length', label: 'コースの長さ', options: [{ value: 'standard', label: 'ふつう' }, { value: 'short', label: '短い' }] },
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

    // ローカルの CPU 戦の結果を、ログインしている人の記録に送る（オンラインはサーバーが記録する。ひとり走りは送らない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || view.players.length < 2 || !controller.game.options.startedAt) return;
        const won = view.winners.includes(view.you);
        const outcome = won ? (view.winners.length === 1 ? 'win' : 'draw') : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    hotseat(view) {
        return !this.controller?.isOnline && view.players.filter(p => !p.isCPU).length >= 2;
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
        const { count, mode, level, length } = this.settings;
        const all = count === 1 || mode === 'all';
        const players = Array.from({ length: count }, (_, i) => {
            if (i === 0) return { name: all && count > 1 ? 'プレイヤー1' : currentUser() || 'あなた', isCPU: false };
            return all ? { name: `プレイヤー${i + 1}`, isCPU: false } : { name: `CPU${count > 2 ? i : ''}`, isCPU: true, cpuLevel: level };
        });
        this.startGame({ players, options: { startedAt: Date.now(), length, seed: createSeed() } });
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
        choose('#count', 'count', Number);
        choose('#mode', 'mode');
        choose('#cpu-level', 'level');
        choose('#length', 'length');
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
        const { count, mode, level, length } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#count', count);
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#length', length);
        document.querySelectorAll('.multi-only').forEach(el => el.classList.toggle('off', count === 1));
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', count === 1 || mode !== 'cpu'));
    }

    renderHelp() {
        $('#help-body').innerHTML = `${Board.helpHtml()}
            <h3 data-tab="操作">操作</h3>
            <p>行き先の点を押して選び、もう1回押すか「この点に決める」で決めます。電球で、おすすめの点を出せます。矢印で1手戻せます（CPU 戦では、あなたの直前の手の前まで戻します）。</p>
            <p><b>CPU の強さ</b>：やさしいは、ほぼでたらめに走ります。ふつうは、速さを抑えて走り、ときどき迷います。つよいは、いちばん少ない手数で走ります。</p>`;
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
        const shown = this.review.apply(view);   // 見返しの間は、過去の局面
        const active = !view.over && this.myTurn();
        this.renderPlayers(shown);
        this.renderGuide(shown);
        Board.render({ board: $('#board'), view: shown, active, pick: this.pick, hint: view.over ? null : this.hint, fresh: this.fresh });
        $('#supply').innerHTML = Board.supplyHtml(shown, this.pick, active);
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
        this.hint = null;
        this.render();
    }

    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        const el = $('#players');
        el.classList.toggle('many', view.players.length > 2);
        el.innerHTML = view.players.map((player, seat) => {
            const active = !view.over && view.current === seat;
            const thinking = active && player.isCPU;
            const won = view.over && view.winners.includes(seat);
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${Board.carIcon(seat)}<span class="detail"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(player.name)}</span><span class="stock">${Board.stockText(view, seat)}</span></span></div>`;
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
        el.innerHTML = `<span class="step-badge">${view.round}手目</span><span class="msg">${text}</span>`;
    }

    // ---- 出来事の演出と音 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        const shared = this.hotseat(view);
        if (Motion.enabled()) {
            this.fresh = true;
            Motion.hold(360);
        }
        const last = fresh.at(-1);
        if (view.over && !prev.over) {
            music.play(!view.winners.length ? 'notify' : shared || view.winners.includes(view.you) ? 'win' : 'lose');
            this.recordLocalResult(view);
        } else if (!shared && last.seat !== view.you && this.myTurn()) music.play('turn');
        else music.play(last.kind === 'out' || last.kind === 'car' ? 'error' : 'place');
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const solo = v.players.length === 1;
        const names = v.winners.map(i => this.nameOf(i)).join('・');
        const title = solo ? (v.cars[0].done ? `${v.cars[0].done.round}手でゴール` : 'ゴールできませんでした')
            : v.winners.length > 1 ? `${names}が同着`
                : !this.hotseat(v) && v.winners[0] === v.you ? 'あなたの勝ち' : `${names}の勝ち`;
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

export default UI;
