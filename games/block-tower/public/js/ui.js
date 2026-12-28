/**
 * 画面の流れ（タイトル・ゲーム・結果・履歴・遊び方）。塔の絵と操作の欄は board.js
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { MIN_PLAYERS, MAX_PLAYERS, OPTIONS } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import * as Board from './board.js';
import { pullable } from './tower.js';
import * as Motion from './motion/motion.js';
import { music } from './music.js';
import { renderHelpPictures } from './help-pictures.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const GAME = 'block-tower';
const SETTINGS_KEY = 'block-tower.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const DEFAULT_COUNT = 2;
const COLLAPSE_MS = 1300;   // 倒れるのを見せてから結果を出す

const $ = (selector) => document.querySelector(selector);
const titleArt = () => `<svg viewBox="0 0 120 84" width="120" height="84">${[0, 1, 2, 3, 4, 5].map(k => (k % 2 ? `<rect class="wood g${k % 3}" x="${32 + (k === 3 ? 6 : 0)}" y="${70 - k * 13}" width="56" height="12" rx="2"/>` : [0, 1, 2].filter(s => !(k === 2 && s === 1)).map(s => `<rect class="wood g${(s + k) % 3}" x="${32 + s * 19}" y="${70 - k * 13}" width="18" height="12" rx="2"/>`).join(''))).join('')}</svg>`;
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
        this.sel = this.freshSel();
        this.logLines = [];
        this.logSeen = 0;
        this.online = new NetplayLobby({
            title: '積み木ぬきタワー',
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
        this.sel = this.freshSel();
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
        clearTimeout(this.resultTimer);
        this.controller?.stop();
        this.controller = null;
        this.view = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('.setup').addEventListener('click', (event) => {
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
            const el = event.target.closest('[data-cmd], [data-layer], [data-slot], [data-step], [data-speed], [data-pull], [data-end]');
            if (!el || el.disabled) return undefined;
            const data = el.dataset;
            if (data.end === 'result') return $('#result').showModal();
            if (data.end === 'again') return $('#again').click();
            if (data.cmd) return this.send(JSON.parse(data.cmd));
            if (data.pull) return this.pull(Number(data.pull), this.sel.speed);
            if (!this.canAct() || this.view.phase !== 'pull') return undefined;
            if (data.layer !== undefined) this.selectLayer(Number(data.layer));
            else if (data.step) this.stepLayer(Number(data.step));
            else if (data.slot !== undefined) this.sel.slot = Number(data.slot);
            else if (data.speed) this.sel.speed = Number(data.speed);
            music.play('select');
            return this.render();
        };
        $('#table').addEventListener('click', tap);
        $('#actions').addEventListener('click', tap);
        this.bindDrag();
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    selectLayer(layer) {
        if (!pullable(this.view.tower).some(p => p.layer === layer)) return this.toast('その段は抜けません');
        if (this.sel.layer !== layer) this.sel.slot = null;
        this.sel.layer = layer;
        return undefined;
    }

    // ▲▼：抜ける段の中で1つ動く
    stepLayer(step) {
        const layers = [...new Set(pullable(this.view.tower).map(p => p.layer))];
        const at = layers.indexOf(this.sel.layer);
        const next = at < 0 ? (step > 0 ? 0 : layers.length - 1) : Math.min(layers.length - 1, Math.max(0, at + step));
        if (layers[next] !== this.sel.layer) this.sel.slot = null;
        this.sel.layer = layers[next];
    }

    pull(dir, speed) {
        const { layer, slot } = this.sel;
        if (layer === null || layer === undefined || slot === null || slot === undefined) return;
        this.send({ type: 'pull', layer, slot, speed, dir });
    }

    // 帯を指で左右へ引くと、速さと向きを整数にして送る
    bindDrag() {
        const area = $('#actions');
        let start = null;
        const block = () => area.querySelector('.drag-block');
        area.addEventListener('pointerdown', (event) => {
            const el = event.target.closest('[data-drag]');
            if (!el || !el.classList.contains('ready')) return;
            start = { x: event.clientX, t: event.timeStamp, id: event.pointerId };
            el.setPointerCapture?.(event.pointerId);
        });
        area.addEventListener('pointermove', (event) => {
            if (start?.id === event.pointerId && block()) block().style.transform = `translateX(${event.clientX - start.x}px)`;
        });
        const end = (event) => {
            if (start?.id !== event.pointerId) return;
            const pulled = event.type === 'pointerup' ? Board.pullFromDrag(event.clientX - start.x, event.timeStamp - start.t) : null;
            start = null;
            if (block()) block().style.transform = '';
            if (pulled) this.pull(pulled.dir, pulled.speed);
        };
        area.addEventListener('pointerup', end);
        area.addEventListener('pointercancel', end);
    }

    renderSetup() {
        const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, label: `${from + i}人` }));
        const rows = [
            { box: '#setup-rows', key: 'count', label: '人数', values: numbers(MIN_PLAYERS, MAX_PLAYERS) },
            { box: '#setup-rows', key: 'level', label: 'CPU', values: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
            { box: '#more-rows', key: 'humans', label: '人', base: '1人', values: numbers(1, this.settings.count) },
            ...OPTIONS.map(o => ({ box: '#more-rows', ...o, base: o.values.find(v => v.value === o.default).label }))
        ];
        const html = (row) => `<div class="row"><span class="row-label">${row.label}</span>
            <div class="segment" data-key="${row.key}" role="radiogroup" aria-label="${row.label}" ${row.base ? `data-default="${row.base}" data-name="${row.label}"` : ''}>${row.values.map(v => {
        const on = String(v.value) === String(this.settings[row.key]);
        return `<button type="button" data-value="${v.value}" ${row.key === 'level' ? `data-level="${v.value}"` : ''} role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${v.label}</button>`;
    }).join('')}</div></div>`;
        ['#setup-rows', '#more-rows'].forEach(box => { $(box).innerHTML = rows.filter(row => row.box === box).map(html).join(''); });
    }

    // ---- 操作 ----

    // 速さの選びは、次の番にも残す
    freshSel() {
        return { layer: null, slot: null, speed: this.sel?.speed ?? 2 };
    }

    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && view.actors.includes(view.you);
    }

    send(command) {
        if (!this.canAct()) return;
        this.hint = null;
        this.sel = this.freshSel();
        this.controller.send(command);
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        if (command.type === 'pull') this.sel = { layer: command.layer, slot: command.slot, speed: command.speed };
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
        if (before && (before.turn !== view.turn || before.phase !== view.phase || before.you !== view.you)) this.sel = this.freshSel();
        this.render();
        if (before) this.effects(before, view);
        if (view.phase !== 'end') clearTimeout(this.resultTimer);
        else if (!$('#result').open) this.scheduleResult(before && before.phase !== 'end');
    }

    effects(before, view) {
        const sound = Board.sound(before, view);
        if (sound) music.play(sound);
        if (view.phase === 'end' && before.phase !== 'end' && view.you !== null) music.play(this.hotseat(view) || view.winners.includes(view.you) ? 'win' : 'lose', { delay: 0.3 });
        else if (view.actors.includes(view.you) && !before.actors.includes(view.you)) music.play('turn', { delay: 0.3 });
    }

    // 倒れたときは、崩れるところを見せてから結果を出す
    scheduleResult(fresh) {
        clearTimeout(this.resultTimer);
        const show = () => { if (this.view?.phase === 'end' && !$('#result').open) this.showResult(); };
        if (fresh && this.view.loser !== null && Motion.enabled()) this.resultTimer = setTimeout(show, COLLAPSE_MS);
        else show();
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
            hint: this.hint?.command ?? null,
            sel: this.sel,
            who: (seat) => this.nameOf(seat)
        };
    }

    render() {
        const view = this.view;
        if (!view) return;
        const ctx = this.context();
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${view.pulls + 1}\n本目`;
        $('#table').innerHTML = Board.renderTable(ctx);
        const last = this.logLines.at(-1) ?? '';
        const text = ctx.hint ? `<div class="advice">おすすめ：<b>${escapeHtml(Board.hintText(ctx.hint, view))}</b></div>` : `<div>${Board.message(ctx)}</div>`;
        $('#message').innerHTML = `<div class="last">${escapeHtml(last)}</div>${text}`;
        let actions;
        if (view.phase === 'end') {
            actions = view.you === null ? '<span class="act-label">終わりました</span>'
                : '<button type="button" class="btn secondary" data-end="result" data-result-guard>結果</button><button type="button" class="btn primary" data-end="again" data-result-guard>もう一度</button>';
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
        if (this.hotseat(view)) return;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const view = this.view;
        const mine = !this.hotseat(view) && view.you !== null;
        $('#result-title').textContent = view.loser === null ? '引き分け'
            : !mine ? `${view.players[view.loser].name}の負け` : view.loser === view.you ? '倒してしまった…' : 'あなたの勝ち！';
        $('#result-note').textContent = view.loser === null ? '塔は立ったままです' : `${view.players[view.loser].name}の番で塔が倒れました`;
        $('#result-list').innerHTML = Board.resultRows(view).map(row => {
            const p = view.players[row.seat];
            return `<li class="${view.winners.includes(p.id) ? 'winner' : ''} ${p.id === view.you ? 'mine' : ''}"><span class="r-place">${view.loser === null ? '引分' : row.place === 1 ? '勝ち' : '負け'}</span><span class="r-name">${escapeHtml(p.name)}</span><span class="r-card">${row.detail}</span></li>`;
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
