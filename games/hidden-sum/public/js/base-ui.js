// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 画面の土台：タイトル・設定・続きから・オンライン・結果・履歴・知らせ
 * 子のクラス（ui.js）が、盤の描き方と操作を書く
 */
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { music } from './music.js';

export const $ = (id) => document.getElementById(id);
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const RESULT_DELAY_MS = 1000;

export default class BaseUI {
    /**
     * spec: { title, keys: [[要素の id, 設定の名前, 値の型]], normalize(保存した値), players(settings, 自分の名前), options(settings),
     *         local（createController の返り値）, lobby（NetplayLobby の minPlayers・maxPlayers・settings など）, eventText(event, names) }
     */
    constructor(spec) {
        this.spec = spec;
        this.settingsKey = `${GAME}.settings`;
        this.settings = spec.normalize(loadJson(this.settingsKey, null));
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.log = [];
        this.resultShown = false;
        this.timers = new Set();
        this.online = new NetplayLobby({
            title: spec.title,
            game: GAME,
            serverUrl: getServerUrl(),
            ...spec.lobby,
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bindBase();
    }

    bindBase() {
        for (const [id, key, parse = String] of this.spec.keys) {
            $(id).addEventListener('click', e => {
                const b = e.target.closest('button[data-value]');
                if (!b) return;
                this.settings[key] = parse(b.dataset.value);
                saveJson(this.settingsKey, this.settings);
                this.renderSettings();
            });
        }
        guardStart($('start'), this.spec.local.peekSavedGame, () => this.startNew());
        $('resume').addEventListener('click', () => {
            const saved = this.spec.local.loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.showTitle();
                return;
            }
            try {
                this.start(saved);
            } catch (error) {
                console.error(error);
                this.spec.local.clearSavedGame();
                this.showTitle();
            }
        });
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('online-button').addEventListener('click', () => this.online.open());
        $('hint').addEventListener('click', () => {
            if (!this.controller || this.controller.isOnline || !this.myTurn) return;
            const command = this.controller.suggest();
            if (command) this.showHint(command);
        });
        $('open-log').addEventListener('click', () => {
            $('log').innerHTML = this.log.length
                ? this.log.map(l => `<li>${escapeHtml(l)}</li>`).reverse().join('')
                : '<li class="empty">まだ何も起きていません</li>';
            $('log-dialog').showModal();
        });
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.controller?.pause?.();
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume?.());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        $('look').addEventListener('click', () => $('result').close());
        $('result-open').addEventListener('click', () => this.showResult());
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch();
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.leave();
            else this.showTitle();
        });
    }

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.clearTimers();
        this.renderSettings();
        $('resume').hidden = !this.spec.local.peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary';
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        for (const [id, key] of this.spec.keys) {
            document.querySelectorAll(`#${id} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(this.settings[key]))));
        }
        $('level').classList.toggle('off', this.settings.mode === 'two');
    }

    startNew() {
        saveStartSettings(`${this.settingsKey}.start`, this.settings);
        this.spec.local.clearSavedGame();
        const me = currentUser() || 'あなた';
        this.start({ players: this.spec.players(this.settings, me), options: this.spec.options(this.settings), level: this.settings.level });
    }

    playAgain() {
        const start = loadStartSettings(`${this.settingsKey}.start`);
        if (!start) return this.startNew();
        const chosen = this.settings;
        this.settings = this.spec.normalize(start);
        try {
            this.startNew();
        } finally {
            this.settings = chosen;
        }
    }

    start(setup) {
        const controller = new this.spec.local.Controller(setup, {
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message)
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.clearTimers();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = controller.getView();
        this.resultShown = this.view.over;
        this.lastSeq = this.view.eventSeq;
        this.log = [];
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.resetBoard();
        this.refresh([]);
    }

    onControllerUpdate() {
        const view = this.controller?.getView();
        if (!view) return;
        this.view = view;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = Math.max(this.lastSeq, view.eventSeq);
        const names = view.players.map((_, seat) => this.nameOf(seat));
        for (const e of fresh) {
            const text = this.spec.eventText(e, names);
            if (text) this.log.push(text);
        }
        this.refresh(fresh);
    }

    refresh(fresh) {
        this.render(fresh);
        const v = this.view;
        $('result-open').hidden = !v.over;
        $('hint').hidden = Boolean(this.controller?.isOnline) || v.over;
        $('hint').disabled = !this.myTurn;
        if (v.over) this.finishGame();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
        this.resetBoard();
        if (this.view) this.render([]);
    }

    get myTurn() {
        const v = this.view;
        return !!v && !v.over && v.current === v.seat;
    }

    send(command) {
        if (!this.myTurn) return;
        this.controller.send(command);
    }

    // 子のクラスが書く
    resetBoard() {}
    render() {}
    showHint() {}
    resultDetail() { return ''; }
    resultBoard() { return ''; }

    nameOf(seat) {
        const v = this.view;
        if (seat === v.seat && !(this.controller?.humanSeats?.length > 1)) return currentUser() || 'あなた';
        return v.players[seat].name;
    }

    resultTitle() {
        const w = this.view.winners ?? [];
        return w.length === 1 ? `${this.nameOf(w[0])}の勝ち` : '引き分け';
    }

    recordLocalResult() {
        const controller = this.controller;
        const v = this.view;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        const id = `${GAME}-${controller.game.seed}`;
        if (this.recorded === id) return;
        this.recorded = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(v.winners, v.seat, v.players.length) });
    }

    finishGame() {
        if (this.resultShown) return;
        this.resultShown = true;
        const v = this.view;
        this.recordLocalResult();
        music.play(v.winners.length !== 1 ? 'notify' : v.seat === null || v.winners[0] === v.seat ? 'win' : 'lose');
        this.after(RESULT_DELAY_MS, () => this.showResult());
    }

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        $('result-title').textContent = this.resultTitle();
        $('result-board').innerHTML = this.resultBoard();
        $('result-detail').textContent = this.resultDetail();
        $('again').hidden = v.seat === null;
        if (!$('result').open) $('result').showModal();
    }

    announce(text) {
        const c = $('callout');
        c.textContent = text;
        c.className = 'callout';
        void c.offsetWidth;
        c.classList.add('show');
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => c.classList.remove('show'), 2400);
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
    }

    after(ms, fn) {
        const id = setTimeout(() => {
            this.timers.delete(id);
            fn();
        }, ms);
        this.timers.add(id);
        return id;
    }

    clearTimers() {
        this.timers.forEach(id => clearTimeout(id));
        this.timers.clear();
    }
}
