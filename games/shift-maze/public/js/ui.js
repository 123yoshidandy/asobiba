/**
 * 画面（タイトル・対局・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 自分の番は、矢印で押す所を選ぶと押したあとの盤が出る。行き先を押して「この手に決める」までは、何も進まない
 */

import { SIZE, CELLS, MIN_PLAYERS, MAX_PLAYERS, HOMES, TREASURE_NAMES, COUNT_OPTIONS, normalizeCount, treasuresEach, pushBoard, reachable, lineOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { SEATS, tileSvg, gemHtml, homeHtml, pawnHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'shift-maze.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const COUNT_LABELS = { short: '3つ', normal: '6つ', all: 'ぜんぶ' };
const RESULT_DELAY_MS = 900;
// 押す向き（上・右・下・左の辺から）と、矢印の字
const ARROWS = ['▼', '◀', '▲', '▶'];
const SHIFT = [[0, 1], [-1, 0], [0, -1], [1, 0]];
const SIDE_NAMES = ['上', '右', '下', '左'];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (count) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || 2));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    const count = clampCount(saved.count);
    const humans = Math.min(count, Math.max(1, Number(saved.humans) || 1));
    return { level: normalizeLevel(saved.level), treasures: normalizeCount(saved.treasures), count, humans };
}

// 結果の見出し
export function resultTitle({ winners, players, you, hotseat }) {
    if (winners.length === players.length && winners.length > 1) return '引き分け';
    const mine = !hotseat && winners.includes(you);
    if (mine) return winners.length === 1 ? 'あなたの勝ち' : '同点で1位';
    return `${winners.map(id => players[id].name).join('・')}の勝ち`;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.sel = { slot: null, rot: 0, to: null };
        this.resultTimer = null;
        this.resultShown = false;
        this.online = new NetplayLobby({
            title: 'ラビリンス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1400,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                cpuLevelSetting(),
                { key: 'treasures', label: '宝の数', options: COUNT_OPTIONS.map((value) => ({ value, label: COUNT_LABELS[value] })) }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        $('#title-art').innerHTML = [
            { shape: 'L', rot: 1, treasure: null }, { shape: 'T', rot: 0, treasure: 0 }, { shape: 'I', rot: 1, treasure: null }, { shape: 'L', rot: 2, treasure: 3 }
        ].map((tile) => `<span>${tileSvg(tile)}</span>`).join('');
        renderHelpPictures($('#help'));
        this.bindStatic();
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
                onError: (message) => this.onError(message)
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

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.sel = { slot: null, rot: 0, to: null };
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
        music.play('shuffle');
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { level, treasures, count, humans } = this.settings;
        let cpu = 0;
        const players = Array.from({ length: count }, (_, seat) => (seat < humans
            ? { name: humans === 1 ? currentUser() || 'あなた' : `プレイヤー${seat + 1}`, isCPU: false }
            : { name: `CPU${++cpu}`, isCPU: true }));
        this.startGame({ players, options: { cpuLevel: level, treasures } });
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

    bindStatic() {
        const choose = (id, attr, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            this.settings.humans = Math.min(this.settings.humans, this.settings.count);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#count', 'data-count', (b) => { this.settings.count = clampCount(b.dataset.count); });
        choose('#humans', 'data-humans', (b) => { this.settings.humans = Number(b.dataset.humans); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#treasures', 'data-treasures', (b) => { this.settings.treasures = normalizeCount(b.dataset.treasures); });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) return this.startGame(saved);
            notifyBrokenSave();
            return this.showTitle();
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            return this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#board').addEventListener('click', (event) => {
            const arrow = event.target.closest('button[data-slot]');
            if (arrow) return this.pickSlot(Number(arrow.dataset.slot));
            const cell = event.target.closest('button[data-cell]');
            if (cell) this.pickCell(Number(cell.dataset.cell));
            return undefined;
        });
        $('#spare').addEventListener('click', () => this.rotate());
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('button[data-act]')?.dataset.act;
            // 決定や「ねらいを見る」の直後の2回目の押しは、同じ場所に出た次のボタンに当たるので捨てる（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.actedAt < 400) return;
            if (act === 'go') this.go();
            else if (act === 'rotate') this.rotate();
            else if (act === 'cancel') this.cancel();
            else if (act === 'reveal') {
                this.actedAt = performance.now();
                this.controller?.reveal();
            }
            else if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id !== 'result') dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && v.phase === 'play' && v.you !== null && v.turn === v.you;
    }

    // 選んでいる押し方で押したあとの盤（押す所を選んでいなければ null）
    preview() {
        const v = this.view;
        const { slot, rot } = this.sel;
        if (slot === null || !this.myTurn()) return null;
        const state = pushBoard(v.board, v.spare, v.players.map((p) => p.pos), slot, rot);
        return { ...state, cells: reachable(state.board, state.pawns[v.you]) };
    }

    pickSlot(slot) {
        if (!this.myTurn()) return;
        if (!this.view.slots.includes(slot)) {
            this.toast('直前の手を押し戻すことはできません');
            return;
        }
        this.sel.slot = slot;
        this.sel.to = null;
        music.play('select');
        this.render();
    }

    pickCell(cell) {
        if (!this.myTurn()) return;
        const preview = this.preview();
        if (!preview) return this.toast('先に、盤のまわりの矢印で押す所を選びます');
        if (!preview.cells.includes(cell)) return this.toast('そこへは通路がつながっていません');
        this.sel.to = cell;
        music.play('select');
        return this.render();
    }

    rotate() {
        if (!this.myTurn()) return;
        this.sel.rot = (this.sel.rot + 1) % 4;
        const preview = this.preview();
        if (preview && !preview.cells.includes(this.sel.to)) this.sel.to = null;
        music.play('select');
        this.render();
    }

    cancel() {
        this.sel = { slot: null, rot: this.view.spare.rot, to: null };
        this.render();
    }

    go() {
        const { slot, rot, to } = this.sel;
        if (!this.myTurn() || slot === null || to === null) return;
        this.actedAt = performance.now();
        this.controller?.send({ type: 'turn', slot, rot, to });
    }

    showHint() {
        if (!this.myTurn() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.sel = { slot: command.slot, rot: command.rot, to: command.to };
        this.render();
        const side = Math.floor(command.slot / 3);
        this.toast(`おすすめ：${SIDE_NAMES[side]}の矢印から押して、光るマスへ`);
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- 更新と音 ----

    onUpdate() {
        if (!this.controller) return;
        const prev = this.view;
        const view = this.controller.getView();
        this.view = view;
        const changed = !prev || prev.ply !== view.ply || prev.you !== view.you;
        if (changed) this.sel = { slot: null, rot: view.spare.rot, to: null };
        const moved = Boolean(prev) && view.ply !== prev.ply;
        if (moved) {
            if (view.phase === 'end') music.play(view.winners.includes(view.you) || view.you === null ? 'win' : 'lose');
            else music.play(view.lastMove?.got !== null ? 'capture' : 'place');
            if (this.myTurn()) music.play('turn', { delay: 0.3 });
        }
        this.render(moved);
        if (view.phase !== 'end') {
            this.resultShown = false;
            return;
        }
        this.recordLocalResult(view);
        if (!this.resultShown && !this.resultTimer) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ローカル対戦（人が1人）の結果を、ログインしている人の記録に送る（オンラインはサーバーが記録する）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.hotseat) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    // ---- 描く ----

    nameOf(seat) {
        const v = this.view;
        return seat === v.you && !v.hotseat ? 'あなた' : v.players[seat].name;
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button type="button" data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
        $('#count').innerHTML = range(MIN_PLAYERS, MAX_PLAYERS).map(n => segment('count', n, `${n}人`, n === s.count)).join('');
        $('#humans').innerHTML = range(1, s.count).map(n => segment('humans', n, `${n}人`, n === s.humans)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#treasures').innerHTML = COUNT_OPTIONS.map(value => segment('treasures', value, COUNT_LABELS[value], value === s.treasures)).join('');
        const cpu = s.count - s.humans;
        $('#setup-note').textContent = `宝は1人${treasuresEach(s.treasures, s.count)}つ${cpu ? `・CPU ${cpu}人` : ''}${s.humans > 1 ? '・1台を回して遊びます' : ''}`;
    }

    render(animate = false) {
        const v = this.view;
        if (!v) return;
        const handoff = v.handoff !== null && v.handoff !== undefined;
        $('#round-info').innerHTML = this.status();
        $('#players').innerHTML = v.players.map(p => `<div class="chip ${v.turn === p.id ? 'active' : ''}">
            ${pawnHtml(p.id)}<span class="c-name">${escapeHtml(this.nameOf(p.id))}</span><span class="c-count">${p.found.length}/${v.each}</span></div>`).join('');
        this.renderBoard(animate);
        const preview = this.preview();
        const spare = preview ? preview.spare : { ...v.spare, rot: this.myTurn() ? this.sel.rot : v.spare.rot };
        $('#spare').innerHTML = `<span class="spare-tile">${tileSvg(spare)}</span><span class="spare-note">${preview ? '次の余り板' : this.myTurn() ? '余り板（押すと回る）' : '余り板'}</span>`;
        let target;
        if (v.you === null) target = `<span class="t-label">${handoff ? 'ねらいは隠れています' : '観戦中'}</span>`;
        else if (v.target === null) target = `<span class="t-label">家へ帰る</span>${homeHtml(v.you)}`;
        else target = `<span class="t-label">${v.hotseat ? escapeHtml(v.players[v.you].name) : 'あなた'}のねらい</span>${gemHtml(v.target)}`;
        $('#target').innerHTML = target;
        this.renderActions();
        $('#hint').hidden = Boolean(this.controller?.isOnline) || v.phase === 'end';
        $('#hint').disabled = !this.myTurn();
    }

    status() {
        const v = this.view;
        if (v.phase === 'end') return '対局終了';
        const who = escapeHtml(this.nameOf(v.turn));
        if (!this.myTurn()) return `${who}の番`;
        if (this.sel.slot === null) return '押す矢印を選ぶ';
        return this.sel.to === null ? '行き先を押す' : 'ボタンで決める';
    }

    renderBoard(animate) {
        const v = this.view;
        const preview = this.preview();
        const board = preview?.board ?? v.board;
        const pawns = preview?.pawns ?? v.players.map(p => p.pos);
        const can = new Set(preview?.cells ?? []);
        const pushed = preview ? this.sel.slot : v.lastPush;
        const line = new Set(pushed === null ? [] : lineOf(pushed));
        const slide = animate && !preview && v.lastPush !== null ? SHIFT[Math.floor(v.lastPush / 3)] : null;
        const cells = Array.from({ length: CELLS }, (_, cell) => {
            const tile = board[cell];
            const here = pawns.map((pos, seat) => (pos === cell ? pawnHtml(seat) : '')).join('');
            const home = HOMES.indexOf(cell);
            const mine = v.target !== null && tile.treasure === v.target;
            const classes = [
                'cell', line.has(cell) ? 'in-line' : '', can.has(cell) ? 'can' : '', this.sel.to === cell && preview ? 'dest' : '',
                mine ? 'goal' : '', slide && line.has(cell) ? 'slide' : ''
            ].join(' ');
            const move = slide ? `--dx:${slide[0]};--dy:${slide[1]};` : '';
            const label = `${Math.floor(cell / SIZE) + 1}行${(cell % SIZE) + 1}列${tile.treasure === null ? '' : `・${TREASURE_NAMES[tile.treasure]}`}`;
            return `<button type="button" class="${classes}" data-cell="${cell}" aria-label="${label}" style="${move}grid-row:${Math.floor(cell / SIZE) + 2};grid-column:${(cell % SIZE) + 2}">
                ${tileSvg(tile)}${home >= 0 && home < v.players.length ? homeHtml(home) : ''}${here ? `<span class="pawns">${here}</span>` : ''}</button>`;
        }).join('');
        const arrows = Array.from({ length: 12 }, (_, slot) => {
            const side = Math.floor(slot / 3);
            const n = (slot % 3) * 2 + 3;
            const area = side === 0 ? `grid-row:1;grid-column:${n}` : side === 2 ? `grid-row:9;grid-column:${n}`
                : side === 1 ? `grid-column:9;grid-row:${n}` : `grid-column:1;grid-row:${n}`;
            const blocked = v.phase === 'play' && !v.slots.includes(slot);
            const chosen = preview && this.sel.slot === slot;
            return `<button type="button" class="arrow side-${side} ${blocked ? 'blocked' : ''} ${chosen ? 'chosen' : ''}" data-slot="${slot}" style="${area}"
                aria-label="${SIDE_NAMES[side]}から${(slot % 3) * 2 + 2}番目の列を押す${blocked ? '（今は押せない）' : ''}">${blocked ? '✕' : ARROWS[side]}</button>`;
        }).join('');
        $('#board').innerHTML = arrows + cells;
    }

    renderActions() {
        const v = this.view;
        const button = (act, label, cls = 'primary', off = false) => `<button type="button" class="btn ${cls}" data-act="${act}" ${off ? 'disabled' : ''}>${label}</button>`;
        let html = '';
        if (v.phase === 'end') {
            html = button('result', '結果', 'secondary') + (v.you === null && !v.hotseat ? '' : button('again', 'もう一度'));
        } else if (v.handoff !== null && v.handoff !== undefined) {
            html = button('reveal', `${escapeHtml(v.players[v.handoff].name)}がねらいを見る`);
        } else if (this.myTurn()) {
            const { slot, to } = this.sel;
            html = button('rotate', '回す', 'secondary') + (slot === null ? '' : button('cancel', 'やめる', 'secondary'))
                + button('go', 'この手に決める', 'primary', slot === null || to === null);
        }
        $('#actions').innerHTML = html;
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showResult() {
        const v = this.view;
        if (!v || v.phase !== 'end' || $('#result').open) return;
        this.resultShown = true;
        $('#result-title').textContent = resultTitle(v);
        $('#result-last').textContent = `${v.ply}手で決着`;
        $('#result-list').innerHTML = [...v.players].sort((a, b) => Number(v.winners.includes(b.id)) - Number(v.winners.includes(a.id)) || b.found.length - a.found.length)
            .map(p => `<li class="${v.winners.includes(p.id) ? 'winner' : ''} ${p.id === v.you && !v.hotseat ? 'mine' : ''}">
                <span style="color:${SEATS[p.id].color}">${SEATS[p.id].mark}</span><span class="r-name">${escapeHtml(v.players[p.id].name)}</span>
                <span class="r-rounds">${p.found.map(id => TREASURE_NAMES[id]).join('')}</span><b class="r-score">${p.found.length}</b></li>`).join('');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
