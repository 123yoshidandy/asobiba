/**
 * 画面の骨組み（タイトル・遊ぶ画面・結果・履歴・遊び方）。札の画面の中身は ui.js が描く
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings, loadJson, saveJson } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const GAME = 'culprit-cards';
const SETTINGS_KEY = 'culprit-cards.settings';
const START_KEY = `${SETTINGS_KEY}.start`;

export const $ = (selector) => document.querySelector(selector);
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export default class TableUI {
    // config: { title, min, max, defaultCount, settings: [{ key, label, options: [[値, 表示]], default, online }] }
    constructor(config) {
        this.config = config;
        this.settings = this.readSettings(SETTINGS_KEY);
        this.controller = null;
        this.view = null;
        this.logLines = [];
        this.logSeen = 0;
        this.hint = null;
        this.online = new NetplayLobby({
            title: config.title,
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: config.min,
            maxPlayers: config.max,
            settings: [
                { key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                ...(config.settings ?? []).map(s => ({ key: s.key, label: s.label, options: s.options.map(([value, label]) => ({ value, label })) }))
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.error(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
    }

    readSettings(key) {
        const saved = loadJson(key, null) ?? {};
        const { min, max, defaultCount, settings = [] } = this.config;
        const count = Math.round(Number(saved.count)) || defaultCount;
        const result = { level: normalizeLevel(saved.level), count: Math.min(max, Math.max(min, count)) };
        for (const s of settings) result[s.key] = s.options.some(([v]) => v === saved[s.key]) ? saved[s.key] : s.default;
        return result;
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
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onUpdate(),
                onError: (message) => this.error(message)
            });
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
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        this.resultClosed = false;
        this.view = controller.getView();
        this.collectLogs();
        this.resetSelection();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        music.play('shuffle');
        this.draw(null);
        if (!controller.isOnline) controller.scheduleCpu();
    }

    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const cpus = Array.from({ length: this.settings.count - 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }));
        const options = Object.fromEntries((this.config.settings ?? []).map(s => [s.key, this.settings[s.key]]));
        this.startGame({ players: [{ name: currentUser() || 'あなた', isCPU: false }, ...cpus], options, level: this.settings.level });
    }

    // 「もう一度」は、終わった対局を始めたときの設定で始める
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = this.readSettings(START_KEY);
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop?.();
        this.controller = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#setup-rows').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            const key = button.parentElement.dataset.key;
            this.settings[key] = key === 'count' ? Number(button.dataset.value) : button.dataset.value;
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
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            if (!this.controller || $('#result').open || this.view?.phase !== 'end') return;
            this.resultClosed = true;
            this.draw(this.view);
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            this.online.rematch();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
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
        $('#board').addEventListener('click', (event) => {
            const end = event.target.closest('[data-end]')?.dataset.end;
            if (end === 'result') return $('#result').showModal();
            if (end === 'again') return $('#again').click();
            this.onTap(event);
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const { min, max, settings = [] } = this.config;
        const rows = [
            { key: 'count', label: '人数', options: Array.from({ length: max - min + 1 }, (_, i) => [min + i, `${min + i}`]) },
            { key: 'level', label: 'CPU', options: Object.entries(LEVELS) },
            ...settings
        ];
        $('#setup-rows').innerHTML = rows.map(row => `<div class="row"><span class="row-label">${row.label}</span>
            <div class="segment" data-key="${row.key}" id="${row.key}" role="radiogroup" aria-label="${row.label}">${row.options.map(([value, label]) => {
        const on = String(value) === String(this.settings[row.key]);
        return `<button type="button" data-value="${value}" ${row.key === 'level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
    }).join('')}</div></div>`).join('');
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const prev = this.view;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view);
        this.collectLogs();
        this.draw(prev);
    }

    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    draw(prev) {
        const view = this.view;
        if (view.phase !== 'end') this.resultClosed = false;
        this.render(prev);
        this.playSounds(prev, view);
        $('#hint').hidden = Boolean(this.controller?.isOnline);
        $('#hint').disabled = !this.canAct();
        if (this.hint && this.hint.at !== view.version) this.hint = null;
        if (this.hint && !this.controller?.isOnline) this.markHint(this.hint.command);
        if (view.phase === 'end') this.showResult();
    }

    playSounds(prev, view) {
        if (!prev) return;
        if (view.phase === 'end' && prev.phase !== 'end') {
            music.play(view.you === null ? 'notify' : view.winners.includes(view.you) ? 'win' : 'lose');
            return;
        }
        if (view.version !== prev.version) music.play('place');
        if (this.canAct() && !this.canAct(prev)) music.play('turn', { delay: 0.15 });
    }

    // 終局の盤を見ている間のボタン
    endButtons() {
        if (this.view.phase !== 'end' || !this.resultClosed) return '';
        const again = this.view.you === null ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        return `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.version, command };
        this.applyHint(command);
        this.render(this.view);
        this.markHint(command);
    }

    // ---- 結果 ----

    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        this.recordLocalResult(this.view);
        if ($('#result').open || this.resultClosed) return;
        document.querySelectorAll('#log-dialog[open], #help[open]').forEach(d => d.close());
        const view = this.view;
        const { note, rows } = this.resultData(view);
        const nameOf = (seat) => (seat === view.you ? 'あなた' : view.players[seat].name);
        const winners = view.winners.map(nameOf).join('・');
        $('#result-title').textContent = view.winners.includes(view.you) && view.winners.length === 1 ? 'あなたの勝ち' : `${winners}の勝ち`;
        $('#result-note').textContent = note;
        $('#result-list').innerHTML = rows.map(row => `<li class="${view.winners.includes(row.seat) ? 'winner' : ''} ${row.seat === view.you ? 'mine' : ''}">
                <span class="r-name">${escapeHtml(nameOf(row.seat))}</span>
                <span class="r-score"><b>${row.score}</b>${row.sub ? `<small>${row.sub}</small>` : ''}</span></li>`).join('');
        // 観戦している人には「もう一度」を出さない
        $('#again').hidden = view.you === null;
        $('#result').showModal();
    }

    error(message) {
        music.play('error');
        this.toast(message);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
