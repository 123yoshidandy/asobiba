/**
 * 画面の流れ（タイトル・ゲーム・結果・履歴・遊び方）。場の描き方は board.js。並べ途中の手はここで持つ
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { MIN_PLAYERS, MAX_PLAYERS, OPTIONS } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import * as Board from './board.js';
import { cardHtml, symbolsSvg } from './art.js';
import { autoArrange } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const GAME = 'thirteen-poker';
const SETTINGS_KEY = 'thirteen-poker.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const DEFAULT_COUNT = 4;

const $ = (selector) => document.querySelector(selector);
const titleArt = () => ['AS', 'KH', 'QD', 'JC', 'TS'].map(c => cardHtml(c)).join('');
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || DEFAULT_COUNT));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    const settings = { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? DEFAULT_COUNT) };
    settings.humans = Math.min(settings.count, Math.max(1, Math.round(Number(saved.humans)) || 1));
    OPTIONS.forEach(o => { settings[o.key] = o.values.some(v => v.value === saved[o.key]) ? saved[o.key] : o.default; });
    return settings;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.hint = null;
        this.sel = Board.emptyArrange();
        this.arrangeKey = null;
        this.logLines = [];
        this.logSeen = 0;
        this.online = new NetplayLobby({
            title: 'チャイニーズポーカー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                ...OPTIONS.map(o => ({ key: o.key, label: o.label, options: o.values })),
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
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        $('#title-art').innerHTML = titleArt();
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
        this.sel = Board.emptyArrange();
        this.arrangeKey = null;
        this.lookedAt = null;
        this.logLines = [];
        this.logSeen = 0;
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
        const { count, humans } = this.settings;
        const people = Array.from({ length: humans }, (_, i) => ({ name: humans > 1 ? `${i + 1}番さん` : currentUser() || 'あなた', isCPU: false }));
        const cpus = Array.from({ length: count - humans }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }));
        const options = Object.fromEntries(OPTIONS.map(o => [o.key, this.settings[o.key]]));
        this.startGame({ players: [...people, ...cpus], options, level: this.settings.level });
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
            this.settings[key] = key === 'count' || key === 'humans' ? Number(button.dataset.value) : button.dataset.value;
            this.settings.count = clampCount(this.settings.count);
            this.settings.humans = Math.min(this.settings.humans, this.settings.count);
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
            const el = event.target.closest('[data-card], [data-row], [data-cmd], [data-act], [data-end]');
            if (!el) return this.takeBack(event);
            if (el.disabled) return undefined;
            if (el.dataset.end === 'result') return $('#result').showModal();
            if (el.dataset.end === 'again') return $('#again').click();
            // 「決定」の直後の2回目の押しは、同じ場所に出た「次へ」に当たり結果を読み飛ばすので捨てる（キーボードは detail が 0）
            if (el.dataset.cmd && event.detail > 0 && performance.now() - this.switchedAt < 400) return undefined;
            if (el.dataset.cmd) return this.send(JSON.parse(el.dataset.cmd));
            if (el.dataset.act) return this.act(el.dataset.act);
            if (!this.arranging()) return undefined;
            if (el.dataset.card) Board.pickCard(this.sel, el.dataset.card);
            else Board.moveTo(this.sel, this.view.hand, Number(el.dataset.row));
            this.hint = null;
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
        const rows = [
            { key: 'count', label: '人数', values: Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => ({ value: MIN_PLAYERS + i, label: `${MIN_PLAYERS + i}人` })) },
            { key: 'humans', label: '人', values: Array.from({ length: this.settings.count }, (_, i) => ({ value: i + 1, label: `${i + 1}人` })) },
            ...OPTIONS,
            { key: 'level', label: 'CPU', values: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
        ];
        $('#setup-rows').innerHTML = rows.map(row => `<div class="row"><span class="row-label">${row.label}</span>
            <div class="segment" data-key="${row.key}" role="radiogroup" aria-label="${row.label}">${row.values.map(v => {
        const on = String(v.value) === String(this.settings[row.key]);
        return `<button type="button" data-value="${v.value}" ${row.key === 'level' ? `data-level="${v.value}"` : ''} role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${v.label}</button>`;
    }).join('')}</div></div>`).join('');
    }

    // ---- 操作 ----

    handoffPending() {
        return Boolean(this.controller?.needsHandoff?.());
    }

    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && view.actors.includes(view.you) && !this.handoffPending();
    }

    arranging() {
        return this.canAct() && this.view.phase === 'set';
    }

    send(command) {
        if (!this.canAct()) return;
        this.hint = null;
        this.controller.send(command);
    }

    // 段の札を選んでから、手札の空いた所を押すと戻る
    takeBack(event) {
        if (!this.arranging() || !event.target.closest('.hand-area') || !this.sel.picked.length) return;
        Board.moveTo(this.sel, this.view.hand, -1);
        this.render();
    }

    act(act) {
        if (act === 'handoff') {
            this.controller.confirmHandoff?.();
            music.play('select');
            return this.render();
        }
        if (!this.arranging()) return undefined;
        this.hint = null;
        if (act === 'set') return this.send({ type: 'set', rows: this.sel.rows.map(row => [...row]) });
        if (act === 'auto') this.sel = { rows: autoArrange(this.view.hand, this.view.bonus === 'on'), picked: [] };
        if (act === 'clear') this.sel = Board.emptyArrange();
        music.play('select');
        return this.render();
    }

    showHint() {
        if (!this.arranging() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command?.rows) return;
        music.play('select');
        this.sel = { rows: command.rows.map(row => [...row]), picked: [] };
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
        if (this.hint && this.hint.at !== view.logCount) this.hint = null;
        // 局か見る席が変わったら、並べ途中を消す
        const key = `${view.round}:${view.you}:${view.phase}`;
        if (this.arrangeKey !== key) {
            this.arrangeKey = key;
            this.switchedAt = performance.now();
            this.sel = Board.emptyArrange();
        }
        this.render();
        if (before) this.effects(before, view);
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    effects(before, view) {
        if (view.round !== before.round) music.play('shuffle');
        else if (view.phase !== 'set' && before.phase === 'set') music.play('draw');
        if (view.phase === 'end' && before.phase !== 'end' && view.you !== null) music.play(this.hotseat(view) || view.winners.includes(view.you) ? 'win' : 'lose', { delay: 0.3 });
    }

    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // 1台で2人以上が交代で遊んでいるか
    hotseat(view) {
        return !this.controller?.isOnline && view.players.filter(p => !p.isCPU).length > 1;
    }

    // ---- 描く ----

    nameOf(seat) {
        return seat === this.view.you && !this.hotseat(this.view) ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    context() {
        return {
            view: this.view,
            can: this.canAct(),
            cover: this.handoffPending(),
            hint: this.hint?.command ?? null,
            sel: this.sel,
            who: (seat) => this.nameOf(seat)
        };
    }

    render() {
        const view = this.view;
        if (!view) return;
        const ctx = this.context();
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${view.round}/${view.rounds}局`;
        $('#table').innerHTML = Board.renderTable(ctx);
        $('#message').innerHTML = `<div class="${Board.isFoul(ctx) ? 'foul' : ''}">${Board.message(ctx)}</div>`;
        let actions;
        if (view.phase === 'end') {
            actions = view.you === null ? '<span class="act-label">終わりました</span>'
                : '<button type="button" class="btn secondary" data-end="result">結果</button><button type="button" class="btn primary" data-end="again">もう一度</button>';
        } else if (ctx.can) actions = Board.renderActions(ctx);
        else actions = `<span class="act-label">${view.you === null ? '観戦しています' : ctx.cover ? '手札は伏せています' : 'ほかの人を待っています'}</span>`;
        $('#actions').innerHTML = actions;
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !this.arranging();
    }

    // ---- 結果 ----

    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        if (this.hotseat(view)) return;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const view = this.view;
        const tied = view.winners.length > 1;
        $('#result-title').textContent = (!this.hotseat(view) && view.you !== null && view.winners.includes(view.you)
            ? (tied ? '同点で1位' : '優勝！')
            : `${view.winners.map(id => view.players[id].name).join('・')}の勝ち`);
        $('#result-note').textContent = `${view.rounds}局の合計`;
        $('#result-list').innerHTML = Board.resultRows(view).map(row => {
            const p = view.players[row.seat];
            return `<li class="${view.winners.includes(p.id) ? 'winner' : ''} ${p.id === view.you ? 'mine' : ''}"><span class="r-place">${row.place}位</span><span class="r-name">${escapeHtml(p.name)}</span><span class="r-card">${row.detail}</span></li>`;
        }).join('');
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
