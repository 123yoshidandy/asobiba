// packages/shell-kit 0.1.2 からコピーしたファイル。ここでは直さず、packages/shell-kit で直してから同期する
/**
 * 画面の土台：タイトル・設定・続きから・オンライン・ダイアログ・履歴・知らせ・結果の記録
 * 盤の描き方と操作は ui.js（このクラスを継いで render などを書く）
 */

import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

export const $ = (selector) => document.querySelector(selector);
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export default class Shell {
    // config: { id, title, rows: [{ key, label, values: [{ value, label }], default }], Controller, saves: { load, peek, clear },
    //           setup(settings) → コントローラーに渡す設定, lobby: NetplayLobby の追加の指定 }
    constructor(config) {
        this.config = config;
        this.settingsKey = `${config.id}.settings`;
        this.settings = this.readSettings(this.settingsKey);
        this.controller = null;
        this.view = null;
        this.hint = null;
        this.sel = {};
        this.logLines = [];
        this.logSeen = 0;
        this.online = new NetplayLobby({
            title: config.title,
            game: config.id,
            serverUrl: getServerUrl(),
            ...config.lobby,
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindShell();
    }

    readSettings(key) {
        const saved = loadJson(key, {}) ?? {};
        return Object.fromEntries(this.config.rows.map((row) => {
            const found = row.values.find(v => String(v.value) === String(saved[row.key]));
            return [row.key, found ? found.value : row.default];
        }));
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
        $('#resume').hidden = !this.config.saves.peek();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary';
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    renderSetup() {
        $('#setup-rows').innerHTML = this.config.rows.map(row => `<div class="row"><span class="row-label">${row.label}</span>
            <div class="segment" data-key="${row.key}" role="radiogroup" aria-label="${row.label}">${row.values.map(v => {
        const on = String(v.value) === String(this.settings[row.key]);
        return `<button type="button" data-value="${v.value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${v.label}</button>`;
    }).join('')}</div></div>`).join('');
    }

    startGame(setup) {
        let controller;
        try {
            controller = new this.config.Controller(setup, { onUpdate: () => this.onUpdate(), onError: (message) => this.onError(message) });
        } catch (error) {
            console.error(error);
            this.config.saves.clear();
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
        this.lookedAt = null;
        this.logLines = [];
        this.logSeen = 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.began();
        this.onUpdate();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        return this.showTitle();
    }

    newGame() {
        saveStartSettings(`${this.settingsKey}.start`, this.settings);
        this.startGame(this.config.setup(this.settings));
    }

    // 「もう一度」：終わった対局を始めたときの設定で始める
    playAgain() {
        const key = `${this.settingsKey}.start`;
        if (!loadStartSettings(key)) return this.newGame();
        const chosen = this.settings;
        this.settings = this.readSettings(key);
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
        return undefined;
    }

    stopGame() {
        if (this.controller) {
            this.controller.stop();
            this.stopped();
        }
        this.controller = null;
        this.view = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- ゲームごとに上書きするところ ----

    began() {}
    stopped() {}
    render() {}
    effects() {}
    tapped() {}
    showHint() {}
    resultText() { return { title: '', note: '' }; }
    outcome() { return null; }

    // ---- 固定の部品 ----

    bindShell() {
        $('#setup-rows').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            const key = button.closest('[data-key]').dataset.key;
            const row = this.config.rows.find(r => r.key === key);
            this.settings[key] = row.values.find(v => String(v.value) === button.dataset.value).value;
            saveJson(this.settingsKey, this.settings);
            this.renderSetup();
        });
        guardStart($('#start'), this.config.saves.peek, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = this.config.saves.load();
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
        const tap = (event) => {
            const el = event.target.closest('[data-tap], [data-end]');
            if (!el || el.disabled) return;
            if (el.dataset.end === 'result') return $('#result').showModal();
            if (el.dataset.end === 'again') return $('#again').click();
            return this.tapped(el);
        };
        $('#table').addEventListener('click', tap);
        $('#actions').addEventListener('click', tap);
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const before = this.view;
        const view = this.controller.getView();
        if (!view) return;
        this.view = view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
        this.record(view);
        if (this.hint && this.hint.at !== view.logCount) this.hint = null;
        this.render();
        if (before) this.effects(before, view);
        else this.effects(view, view);
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    endActions() {
        return this.view.you === null ? '<span class="act-label">終わりました</span>'
            : '<button type="button" class="btn secondary" data-end="result">結果</button><button type="button" class="btn primary" data-end="again">もう一度</button>';
    }

    // ---- 結果 ----

    record(view) {
        const controller = this.controller;
        if (controller.isOnline || view.hotseat || view.phase !== 'end') return;
        const id = `${this.config.id}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: this.config.id, id, outcome: this.outcome(view) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const { title, note } = this.resultText(this.view);
        $('#result-title').textContent = title;
        $('#result-note').textContent = note;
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
