/**
 * 画面の流れ（タイトル・ゲーム・結果・履歴・遊び方）。盤の描き方と操作は board.js
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { MIN_PLAYERS, MAX_PLAYERS, OPTIONS, SETTING_VALUES } from './game.js';
import { createDeckStore, DECKS_KEY } from './deck-store.js';
import { createDeckEditor } from './deck-editor.js';
import { createDeckPicker } from './deck-pick.js';
import { deckChoices, deckOptions, isDeckChoice } from './deck-choice.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import * as Board from './board.js';
import Reveal from './reveal.js';
import { loadArt } from './card-art.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const GAME = 'vobaca-break';
const SETTINGS_KEY = 'vobaca-break.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const GUARD_MS = 450; // 場面が進んだ直後の、指やマウスの押し直しは受けない（二度押しで次の操作を押さない）
const deckStore = createDeckStore();   // 組む画面・設定・持ち込みで同じものを使う

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    const settings = { level: normalizeLevel(saved.level) };
    OPTIONS.forEach(o => { settings[o.key] = isDeckChoice(saved[o.key], deckStore) ? saved[o.key] : o.default; });
    return settings;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.hint = null;
        this.sel = {};
        this.logLines = [];
        this.logSeen = 0;
        this.reveal = new Reveal($('#reveal'));
        this.online = new NetplayLobby({
            title: 'ハイキュー!! バボカ!! BREAK',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                ...OPTIONS.map(o => ({ key: o.key, label: o.onlineLabel, options: SETTING_VALUES })),
                { key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.editor = createDeckEditor({
            store: deckStore,
            onClose: () => {
                this.dropMissingDecks();
                saveJson(SETTINGS_KEY, this.settings);
                this.renderSetup();
                this.picker.refresh();
            }
        });
        this.picker = createDeckPicker({
            store: deckStore,
            send: (command) => this.send(command),
            openEditor: () => this.editor.open(),
            leave: () => this.online.leave()   // 確かめは選ぶ画面の中でする（部屋の窓は、この画面の後ろになる）
        });
        // ほかのタブで保存されたデッキを読み直す
        globalThis.addEventListener?.('storage', (event) => {
            if (event.key !== null && event.key !== DECKS_KEY) return; // 対局の途中の保存などでは、選ぶ欄を描き直さない
            this.editor.sync(event);
            this.dropMissingDecks();
            this.renderSetup();
            this.picker.refresh();
        });
        this.bindStatic();
        $('#title-art').innerHTML = Board.titleArt();
        renderHelpPictures($('#help'));
        loadArt();
    }

    onError(message) {
        music.play('error');
        this.toast(message);
        this.syncPicker(); // 持ち込みを断られたら、選ぶ画面を出し直す
    }

    // 持ち込むデッキを選ぶ画面。退出で決着した部屋では出さない
    syncPicker() {
        if (!this.controller || !this.view) return;
        this.picker.sync(this.controller.lobby?.status === 'ended' ? null : this.view);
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
        this.lookedAt = null;
        this.logLines = [];
        this.logSeen = 0;
        this.reveal.reset();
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
        const { options, error } = deckOptions(this.settings, deckStore);
        if (error) return this.toast(error);
        saveStartSettings(START_KEY, this.settings);
        return this.startGame({ players: [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options, level: this.settings.level });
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
        this.reveal.reset();
        this.picker.close();
        ['#result', '#log-dialog', '#pile-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#setup-rows').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            const key = button.closest('[data-key]').dataset.key;
            this.settings[key] = button.dataset.value;
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        $('#deck-button').addEventListener('click', () => this.editor.open());
        $('#setup-rows').addEventListener('change', (event) => {
            const select = event.target.closest('select[data-key]');
            if (!select) return;
            this.settings[select.dataset.key] = select.value;
            saveJson(SETTINGS_KEY, this.settings);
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
            const el = event.target.closest('[data-cmd], [data-tap], [data-end]');
            if (!el || el.disabled) return;
            if (el.dataset.end === 'result') return $('#result').showModal();
            if (el.dataset.end === 'again') return $('#again').click();
            if (el.dataset.cmd) {
                if (event.detail > 0 && performance.now() < this.guardUntil) return undefined;
                return this.send(JSON.parse(el.dataset.cmd));
            }
            if (el.dataset.tap === 'zoom') return this.showCards(Board.zoomDialog(Number(el.dataset.code)));
            if (el.dataset.tap === 'pile') return this.showPile(Number(el.dataset.seat), el.dataset.area);
            // 自分で選び直したら、おすすめの表示は消す（案内が見えるように）
            this.hint = null;
            Board.onTap(el, this.context());
            // 同じ所が「ロストする」に替わるので、二度押しで確かめを飛ばさない
            if (el.dataset.tap === 'giveup') this.guardUntil = performance.now() + GUARD_MS;
            music.play('select');
            return this.render();
        };
        $('#table').addEventListener('click', tap);
        $('#actions').addEventListener('click', tap);
        $('#message').addEventListener('click', tap);
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    // 消した・使えなくなったデッキを選んでいたら、もとに戻す
    dropMissingDecks() {
        OPTIONS.forEach(o => { if (!isDeckChoice(this.settings[o.key], deckStore)) this.settings[o.key] = o.default; });
    }

    // デッキは自作が10個まで増えるので、選択の欄にする
    renderSetup() {
        const choices = deckChoices(deckStore);
        const decks = OPTIONS.map(o => `<div class="row"><span class="row-label">${o.label}</span>
            <select class="deck-select" data-key="${o.key}" aria-label="${o.label}のデッキ">${choices.map(c => `<option value="${c.value}" ${c.value === this.settings[o.key] ? 'selected' : ''} ${c.disabled ? 'disabled' : ''}>${escapeHtml(c.label)}${c.disabled ? '（未完成）' : ''}</option>`).join('')}</select></div>`).join('');
        const levels = Object.entries(LEVELS).map(([value, label]) => {
            const on = value === this.settings.level;
            return `<button type="button" data-value="${value}" data-level="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        }).join('');
        $('#setup-rows').innerHTML = `${decks}<div class="row"><span class="row-label">CPU</span><div class="segment" data-key="level" role="radiogroup" aria-label="CPU">${levels}</div></div>`;
    }

    // ---- 操作 ----

    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && view.actors.includes(view.you);
    }

    send(command) {
        if (!this.canAct()) return;
        this.hint = null;
        this.sel = {};
        this.reveal.clear(); // 次の操作に進んだら、出ている札は閉じる
        // seen は、どの場面の操作か（オンラインで、遅れて届いた操作が次の場面に当たらないように）。デッキは両者が同時に送るので添えない
        this.controller.send(this.controller.isOnline && command.type !== 'deck' ? { ...command, seen: this.view.steps } : command);
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.sel = Board.hintSelection(command, this.view);
        this.hint = { at: this.view.logCount, command };
        this.render();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const before = this.view;
        const view = this.controller.getView();
        this.view = view;
        this.collectLogs();
        this.recordLocalResult(view);
        if (before?.steps !== view.steps) this.guardUntil = performance.now() + GUARD_MS;
        // 局面が進んだら、選んでいた札を外す
        if (before && before.logCount !== view.logCount) this.sel = {};
        if (this.hint && this.hint.at !== view.logCount) this.hint = null;
        this.render();
        this.syncPicker();
        this.reveal.update(view, (seat) => this.nameOf(seat));
        if (before) this.effects(before, view);
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    effects(before, view) {
        const sound = Board.sound(before, view);
        if (sound) music.play(sound);
        if (view.phase === 'end' && before.phase !== 'end' && view.you !== null) music.play(view.winners.includes(view.you) ? 'win' : 'lose', { delay: 0.3 });
        else if (view.actors.includes(view.you) && !before.actors.includes(view.you)) music.play('turn', { delay: 0.3 });
    }

    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // ---- 描く ----

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    context() {
        return {
            view: this.view,
            can: this.canAct(),
            hint: this.hint?.command ?? null,
            sel: this.sel,
            who: (seat) => this.nameOf(seat)
        };
    }

    render() {
        const view = this.view;
        if (!view) return;
        const ctx = this.context();
        $('#mode-info').textContent = view.phase === 'end' ? '終了'
            : Board.info(view); // 幅が狭いので、番は下の案内に任せる
        $('#table').innerHTML = Board.renderTable(ctx);
        const last = view.phase === 'end' ? '' : this.logLines.at(-1) ?? ''; // 終局は勝敗の行だけ
        const detail = Board.detail(ctx);
        const long = detail.replace(/<[^>]*>/g, '').length > 70;
        const text = ctx.hint ? `<div class="advice">おすすめ：<b>${escapeHtml(Board.hintText(ctx.hint, view))}</b></div>` : detail ? '' : `<div>${Board.message(ctx)}</div>`;
        $('#message').innerHTML = `${detail ? `<div class="detail ${long ? 'long' : ''}">${detail}</div>` : `<div class="last">${escapeHtml(last)}</div>`}${text}`;
        let actions;
        if (view.phase === 'end') {
            actions = view.you === null ? '<span class="act-label">終わりました</span>'
                : '<button type="button" class="btn secondary" data-end="result">結果</button><button type="button" class="btn primary" data-end="again">もう一度</button>';
        } else if (ctx.can) actions = Board.renderActions(ctx);
        else actions = `<span class="act-label">${view.you === null ? '観戦しています' : 'ほかの人の番です'}</span>`;
        $('#actions').innerHTML = actions;
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !ctx.can;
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
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const view = this.view;
        $('#result-title').textContent = view.you !== null && view.winners.includes(view.you) ? 'あなたの勝ち' : `${view.winners.map(id => view.players[id].name).join('')}の勝ち`;
        $('#result-note').textContent = Board.resultNote;
        $('#result-list').innerHTML = Board.resultRows(view).map(row => {
            const p = view.players[row.seat];
            return `<li class="${view.winners.includes(p.id) ? 'winner' : ''} ${p.id === view.you ? 'mine' : ''}"><span class="r-place">${row.place}位</span><span class="r-name">${escapeHtml(p.name)}</span><span class="r-card">${row.detail}</span></li>`;
        }).join('');
        // 観戦している人には「もう一度」を出さない
        $('#again').hidden = view.you === null;
        $('#result').showModal();
    }

    // コートの札（下のガッツも）と、使い終わった札の中身
    showPile(seat, area) {
        this.showCards(Board.pileDialog(this.view, seat, area, (id) => (id === this.view.you ? 'あなた' : this.view.players[id].name)));
    }

    showCards({ title, html }) {
        $('#pile-title').textContent = title;
        $('#pile-list').innerHTML = html;
        $('#pile-dialog').showModal();
        $('#pile-list').scrollTop = 0;
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
