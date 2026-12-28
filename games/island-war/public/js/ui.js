/**
 * 画面の流れ（タイトル・ゲーム・結果・履歴・遊び方）。地図と操作の欄は board.js
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { MIN_PLAYERS, MAX_PLAYERS, OPTIONS } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import * as Board from './board.js';
import { COUNT } from './map.js';
import { music } from './music.js';
import { renderHelpPictures } from './help-pictures.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const GAME = 'island-war';
const SETTINGS_KEY = 'island-war.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const DEFAULT_COUNT = 3;

const $ = (selector) => document.querySelector(selector);
const titleArt = () => Board.mapSvg({ owner: Array.from({ length: COUNT }, (_, i) => [0, 1, 2, 3, 4][Math.floor(i / 5)] ?? 4), armies: Array(COUNT).fill('') });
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
            title: 'しまじま合戦',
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
            const el = event.target.closest('[data-cmd], [data-spot], [data-amount], [data-end]');
            if (!el || el.disabled) return undefined;
            // 操作した直後に、同じ場所へ出た別のボタンを2回目の押しで押さないようにする。同じ操作のくり返しは通す（キーボードは detail が 0）
            const key = el.dataset.cmd ?? el.dataset.end;
            if (key !== undefined) {
                if (event.detail > 0 && performance.now() - this.sentAt < 400 && key !== this.sentKey) return undefined;
                this.sentAt = performance.now();
                this.sentKey = key;
            }
            const data = el.dataset;
            if (data.end === 'result') return $('#result').showModal();
            if (data.end === 'again') return $('#again').click();
            if (data.cmd) return this.send(JSON.parse(data.cmd));
            if (!this.canAct()) return undefined;
            if (data.amount !== undefined) {
                this.sel.amount = Number(data.amount);
                if (this.view.phase === 'place') this.sel.to = null; // 置く数を変えたら、下見はやめる
            } else return this.tapSpot(Number(data.spot));
            music.play('select');
            return this.render();
        };
        $('#table').addEventListener('click', tap);
        $('#actions').addEventListener('click', tap);
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    // 領地を押した：増兵は1人ならそのまま置き、5人・全部は下見して同じ領地をもう一度で置く。攻撃と移動は、元と先を選ぶ
    tapSpot(spot) {
        const view = this.view;
        if (!Board.targets(view, this.sel).includes(spot)) return undefined;
        if (view.phase === 'place') {
            const n = this.sel.amount === 0 ? view.reserve : Math.min(this.sel.amount, view.reserve);
            if (this.sel.amount === 1 || this.sel.to === spot) {
                this.sel.to = null;
                return this.send({ type: 'place', to: spot, n });
            }
            this.sel.to = spot;
            this.hint = null;
            music.play('select');
            return this.render();
        }
        const { from } = this.sel;
        // 自分の領地を押し直したら、元を選び直す（移動では、元を選んだあとの自分の領地は先になる）
        const asTarget = from !== null && spot !== from && (view.phase === 'move' || view.owner[spot] !== view.turn);
        if (asTarget) this.sel.to = spot;
        else Object.assign(this.sel, { from: from === spot ? null : spot, to: null });
        this.hint = null;
        music.play('select');
        return this.render();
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

    // 一度に置く数の選びは、次の番にも残す
    freshSel() {
        return { from: null, to: null, amount: this.sel?.amount ?? 1 };
    }

    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && view.actors.includes(view.you);
    }

    send(command) {
        if (!this.canAct()) return;
        this.hint = null;
        // 続けて攻めたり置いたりできるように、選びは残す（合わなくなった分は onUpdate で外す）
        this.controller.send(command);
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        if (command.from !== undefined) Object.assign(this.sel, { from: command.from, to: command.to });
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
        this.keepSel(view);
        this.render();
        if (before) this.effects(before, view);
        if (view.phase !== 'end') return;
        if (!$('#result').open) this.showResult();
    }

    // 兵が足りなくなった元や、取った先の選びは外す
    keepSel(view) {
        const { from, to } = this.sel;
        if (from !== null && (view.owner[from] !== view.turn || view.armies[from] < 2)) Object.assign(this.sel, { from: null, to: null });
        else if (to !== null && view.phase === 'attack' && view.owner[to] === view.turn) this.sel.to = null;
    }

    effects(before, view) {
        const sound = Board.sound(before, view);
        if (sound) music.play(sound);
        if (view.phase === 'end' && before.phase !== 'end' && view.you !== null) music.play(this.hotseat(view) || view.winners.includes(view.you) ? 'win' : 'lose', { delay: 0.3 });
        else if (view.actors.includes(view.you) && !before.actors.includes(view.you)) music.play('turn', { delay: 0.3 });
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
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${view.round}/${view.rounds}巡\n${view.goal}地で勝ち`;
        $('#table').innerHTML = Board.renderTable(ctx);
        const last = view.battle ? Board.battleText(view.battle) : this.logLines.at(-1) ?? '';
        const text = ctx.hint ? `<div class="advice">おすすめ：<b>${escapeHtml(Board.hintText(ctx.hint))}</b></div>` : `<div>${Board.message(ctx)}</div>`;
        $('#message').innerHTML = `<div class="last">${escapeHtml(last)}</div>${text}`;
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
        if (this.hotseat(view)) return;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const view = this.view;
        const mine = !this.hotseat(view) && view.you !== null && view.winners.includes(view.you);
        $('#result-title').textContent = mine ? (view.winners.length > 1 ? '引き分け' : 'あなたの勝ち！') : `${view.winners.map(id => view.players[id].name).join('・')}の勝ち`;
        $('#result-note').textContent = view.reason === 'limit' ? `${view.rounds}巡になったので、領地の数で決めました` : view.rule === 'long' ? '全部の領地を取りました' : `${view.goal}の領地を取りました`;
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
