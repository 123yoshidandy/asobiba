/**
 * 画面の流れ（タイトル・ゲーム・端末を渡す・結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import * as Board from './board.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const GAME = 'village-night';
const SETTINGS_KEY = 'village-night.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const DEFAULT_COUNT = 6;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || DEFAULT_COUNT));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    const count = clampCount(saved.count ?? DEFAULT_COUNT);
    const humans = Math.min(count, Math.max(1, Math.round(Number(saved.humans)) || 1));
    return { level: normalizeLevel(saved.level), count, humans };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.hint = null;
        this.sel = {};
        this.online = new NetplayLobby({
            title: '人狼',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
        $('#title-art').innerHTML = Board.titleArt();
        renderHelpPictures($('#help'));
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary';
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, { onUpdate: () => this.onUpdate(), onError: (message) => this.onError(message) });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.hint = null;
        this.sel = {};
        this.seen = null;
        this.lookedAt = null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        return this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, humans, level } = this.settings;
        const people = Array.from({ length: humans }, (_, i) => ({ name: humans === 1 ? currentUser() || 'あなた' : `プレイヤー${i + 1}`, isCPU: false }));
        const cpus = Array.from({ length: count - humans }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }));
        this.startGame({ players: [...people, ...cpus], options: { cpuLevel: level }, level });
    }

    // 「もう一度」：終わった対局を始めたときの設定で始める
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = loadSettings(START_KEY);
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
        return undefined;
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.view = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#setup-rows').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            const key = button.closest('[data-key]').dataset.key;
            if (key === 'count') {
                this.settings.count = clampCount(button.dataset.value);
                this.settings.humans = Math.min(this.settings.humans, this.settings.count);
            } else if (key === 'humans') {
                this.settings.humans = Number(button.dataset.value);
                this.settings.count = clampCount(Math.max(this.settings.count, this.settings.humans));
            } else this.settings[key] = button.dataset.value;
            saveJson(SETTINGS_KEY, this.settings);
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
            return this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => {
            this.lookedAt = this.controller;
            $('#result').close();
            this.render();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = Board.history(this.view);
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        $('#hint').addEventListener('click', () => this.showHint());
        const tap = (event) => {
            const el = event.target.closest('[data-cmd], [data-tap], [data-end]');
            if (!el || el.disabled) return;
            if (el.dataset.end === 'result') return $('#result').showModal();
            if (el.dataset.end === 'again') return $('#again').click();
            // 「名乗る」などの直後の2回目の押しは、同じ場所に出た発言のボタンに当たるので捨てる（キーボードは detail が 0）
            if (el.dataset.cmd && event.detail > 0 && performance.now() - this.switchedAt < 400) return undefined;
            if (el.dataset.cmd) return this.send(JSON.parse(el.dataset.cmd));
            if (el.dataset.tap.startsWith('kind-')) this.switchedAt = performance.now();
            Board.onTap(el, this.context());
            music.play('select');
            return this.render();
        };
        $('#table').addEventListener('click', tap);
        $('#actions').addEventListener('click', tap);
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const range = (from, to, unit) => Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, label: `${from + i}${unit}` }));
        const rows = [
            { key: 'count', label: '人数', values: range(MIN_PLAYERS, MAX_PLAYERS, '人') },
            { key: 'humans', label: '遊ぶ人', values: range(1, MAX_PLAYERS, '') },
            { key: 'level', label: 'CPU', values: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
        ];
        $('#setup-rows').innerHTML = rows.map(row => `<div class="row"><span class="row-label">${row.label}</span>
            <div class="segment" data-key="${row.key}" role="radiogroup" aria-label="${row.label}">${row.values.map(v => {
        const on = String(v.value) === String(this.settings[row.key]);
        return `<button type="button" data-value="${v.value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${v.label}</button>`;
    }).join('')}</div></div>`).join('');
        $('#roles-note').textContent = Board.compositionText(this.settings.count);
    }

    // ---- 操作 ----

    canAct() {
        return !!this.view?.myTurn && !Board.needsCover(this.view, this.seen);
    }

    send(command) {
        if (!this.canAct()) return;
        this.hint = null;
        this.sel = {};
        this.controller.send(command);
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.sel = Board.selectionOf(command);
        this.hint = { at: this.view.logCount, command };
        this.render();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const before = this.view;
        const view = this.controller.getView();
        this.view = view;
        this.recordLocalResult(view);
        // 段階や席が変わったら、選びかけを消す（ほかの人の発言では消さない）
        if (!before || before.you !== view.you || before.phase !== view.phase || before.day !== view.day || before.myTurn !== view.myTurn) {
            this.sel = {};
            this.hint = null;
        }
        this.render();
        if (before) this.effects(before, view);
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    effects(before, view) {
        const sound = Board.sound(before, view);
        if (sound) music.play(sound);
        if (view.phase === 'end' && before.phase !== 'end' && view.you !== null && !view.hotseat) music.play(view.winners.includes(view.you) ? 'win' : 'lose', { delay: 0.3 });
        else if (view.myTurn && !before.myTurn) music.play('turn', { delay: 0.3 });
    }

    context() {
        const view = this.view;
        return {
            view,
            can: this.canAct(),
            hint: this.hint?.command ?? null,
            covered: Board.needsCover(view, this.seen),
            seen: () => { this.seen = Board.coverKey(view); },
            sel: this.sel
        };
    }

    render() {
        const view = this.view;
        if (!view) return;
        const ctx = this.context();
        $('#mode-info').textContent = Board.info(view);
        $('#table').innerHTML = Board.renderTable(ctx);
        const talk = $('#table .talk');
        if (talk) talk.scrollTop = talk.scrollHeight;
        $('#message').innerHTML = ctx.hint
            ? `<div class="advice">おすすめ：<b>${escapeHtml(Board.hintText(ctx.hint, view))}</b></div>`
            : `<div>${escapeHtml(Board.message(ctx))}</div>`;
        let actions;
        if (view.phase === 'end') {
            actions = view.you === null && !view.hotseat ? '<span class="act-label">終わりました</span>'
                : '<button type="button" class="btn secondary" data-end="result">結果</button><button type="button" class="btn primary" data-end="again">もう一度</button>';
        } else actions = ctx.can ? Board.renderActions(ctx) : `<span class="act-label">${Board.waitText(view)}</span>`;
        $('#actions').innerHTML = actions;
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !ctx.can;
    }

    // ---- 結果 ----

    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.hotseat || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const view = this.view;
        $('#result-title').textContent = view.winner === 'village' ? '村の勝ち' : '人狼の勝ち';
        $('#result-note').textContent = !view.hotseat && view.you !== null
            ? (view.winners.includes(view.you) ? 'あなたの陣営の勝ちです' : 'あなたの陣営の負けです') : '全員の役';
        $('#result-list').innerHTML = Board.resultRows(view);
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
