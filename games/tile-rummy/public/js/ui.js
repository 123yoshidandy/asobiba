/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 自分の番は、場と手札を「作業中の状態」（work.js）に写して、タイルを選んで動かす（押す／引っぱる）。
 * 「確定」で、番の終わりの場をまるごと1つの操作として送る。「元に戻す」で番の初めの状態に戻す
 * 相手の番は、ビューの場をそのまま見せ、直前に出されたタイルに印を付ける
 * 席は、ほかの人を上に（自分の次の番の人から順に）、自分を下に置く
 */

import { MIN_PLAYERS, MAX_PLAYERS, INITIAL_POINTS, normalizeCount, analyzeSet, checkPlay, sortTiles, handPoints } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { tileHtml, backHtml } from './art.js';
import { createWork, cloneWork, isChanged, moveTiles, valuesOf, freshPoints, setProblem } from './work.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'tile-rummy';
const SETTINGS_KEY = 'tile-rummy.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const SORT_MODES = { number: '数字順', color: '色順' };
const DRAG_START_PX = 8;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizeSort = (mode) => (Object.hasOwn(SORT_MODES, mode) ? mode : 'number');

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: normalizeCount(saved.count), sort: normalizeSort(saved.sort) };
    } catch {
        return { level: 'normal', count: 2, sort: 'number' };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.work = null;       // 自分の番の、作業中の場と手札
        this.workMoves = -1;    // work を作ったときの手数（ビューの手数が進んだら作り直す）
        this.picked = [];       // 選んだタイル
        this.drawn = [];        // 引いたばかりのタイル（印を付ける）
        this.history = [];      // この番の並べ替えの控え（1手ずつ戻す）
        this.rivalPlaced = new Set();   // 自分の前の番より後に、ほかの人が場に出したタイル
        this.resultShown = false;
        this.hint = null;
        this.couldAct = false;
        this.drag = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'ラミーキューブ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
        this.renderTitleArt();
        renderHelpPictures($('#help'));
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
                onUpdate: () => this.onUpdate(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null;
        this.picked = [];
        this.drawn = [];
        this.history = [];
        this.rivalPlaced = new Set();
        this.resultShown = false;
        this.work = null;
        this.workMoves = -1;
        this.couldAct = false;
        this.recordedId = null;
        this.view = this.controller.getView();
        this.noteRivalMove(this.view);
        this.syncWork();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { level, count } = this.settings;
        const names = [...CPU_NAMES];
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...Array.from({ length: count - 1 }, (_, i) => ({ name: names[i], isCPU: true }))];
        this.startGame({ players, options: {}, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), sort: chosen.sort };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.endDrag();
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, attr, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#count', 'data-count', (b) => { this.settings.count = normalizeCount(b.dataset.count); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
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
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#board').addEventListener('click', (event) => this.onBoardClick(event));
        $('#hand').addEventListener('click', (event) => this.onHandClick(event));
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });
        $('#me').addEventListener('click', (event) => {
            if (!event.target.closest('.sort-btn')) return;
            const modes = Object.keys(SORT_MODES);
            this.settings.sort = modes[(modes.indexOf(this.settings.sort) + 1) % modes.length];
            saveSettings(this.settings);
            this.render();
        });
        document.addEventListener('pointerdown', (event) => this.onPointerDown(event));

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        $('#count').innerHTML = [2, 3, 4].map(n => segment('count', n, `${n}人`, n === s.count)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
    }

    renderTitleArt() {
        const tiles = ['R7a', 'R8a', 'R9a', 'J1', 'B7a'];
        $('#title-art').innerHTML = tiles.map((tile, i) => tileHtml(tile, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 状態 ----

    // 自分が操作できる番か
    active() {
        const view = this.view;
        return !!view && view.phase === 'play' && view.turn === view.you && view.you !== null;
    }

    // 自分の番なら作業中の状態を用意し、そうでなければ捨てる。ビューの手数が進んだら作り直す
    syncWork() {
        if (!this.active()) {
            this.work = null;
            this.workMoves = -1;
            this.picked = [];
            this.history = [];
            return;
        }
        if (!this.work || this.workMoves !== this.view.moves) {
            this.work = createWork(this.view);
            this.workMoves = this.view.moves;
            this.picked = [];
            this.history = [];
            this.hint = null;
        }
    }

    // ほかの人が場に出したタイルを覚える（自分が打ったら忘れる）
    noteRivalMove(view) {
        const move = view.lastMove;
        if (!move) return;
        if (move.seat === view.you) this.rivalPlaced = new Set();
        else move.placed.forEach(t => this.rivalPlaced.add(t));
    }

    // ---- 操作 ----

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    isOnHand(tile) {
        return this.work.hand.includes(tile);
    }

    onHandClick(event) {
        if (!this.active() || this.drag?.moved) return;
        const el = event.target.closest('.tile[data-tile]');
        if (!el) {
            // 手札の余白：選んだ場のタイルを、手札に戻す
            const back = this.picked.filter(t => !this.isOnHand(t));
            if (back.length > 0) this.moveTo(back, { hand: true });
            return;
        }
        const tile = el.dataset.tile;
        if (this.picked.includes(tile)) this.picked = this.picked.filter(t => t !== tile);
        else {
            const boardPicked = this.picked.some(t => !this.isOnHand(t));
            this.picked = boardPicked ? [tile] : [...this.picked, tile];
        }
        music.play(this.picked.includes(tile) ? 'select' : 'cancel');
        this.renderPlay();
    }

    onBoardClick(event) {
        if (!this.active() || this.drag?.moved) return;
        const tileEl = event.target.closest('.tile[data-tile]');
        const setEl = event.target.closest('.set[data-set]');
        if (event.target.closest('.new-set')) {
            if (this.picked.length === 0) return this.reject('先に、動かすタイルを選びます');
            return this.moveTo(this.picked, { newSet: true });
        }
        if (!setEl) return undefined;
        const index = Number(setEl.dataset.set);
        if (tileEl && this.picked.includes(tileEl.dataset.tile)) {
            this.picked = this.picked.filter(t => t !== tileEl.dataset.tile);
            music.play('cancel');
            return this.renderPlay();
        }
        if (this.picked.length > 0) {
            const set = this.work.table[index];
            if (this.picked.every(t => set.includes(t))) {
                // 同じ組の別のタイルは、選びに足す。余白なら、選ぶのをやめる
                this.picked = tileEl ? [...this.picked, tileEl.dataset.tile] : [];
                music.play(tileEl ? 'select' : 'cancel');
                return this.renderPlay();
            }
            return this.moveTo(this.picked, { set: index });
        }
        if (tileEl) {
            this.picked = [tileEl.dataset.tile];
            music.play('select');
            this.renderPlay();
        }
        return undefined;
    }

    // 選んだタイル（か引っぱったタイル）を動かす
    moveTo(tiles, target) {
        const before = cloneWork(this.work);
        const result = moveTiles(this.work, tiles, target);
        if (!result.ok) return this.reject(result.error);
        this.remember(before);
        this.picked = [];
        this.hint = null;
        music.play('place');
        this.renderPlay();
        return undefined;
    }

    // 形が変わったときだけ、前の形を控える
    remember(before) {
        const shape = (work) => JSON.stringify([work.table, work.hand]);
        if (shape(before) !== shape(this.work)) this.history.push(before);
    }

    act(act) {
        if (act === 'result') return this.showResult();
        if (act === 'draw') {
            if (!this.active() || isChanged(this.work, this.view)) return undefined;
            this.picked = [];
            return this.controller?.send({ type: 'draw' });
        }
        if (act === 'undo') {
            if (!this.active()) return undefined;
            this.work = this.history.pop() ?? createWork(this.view);
            this.picked = [];
            this.hint = null;
            music.play('cancel');
            return this.renderPlay();
        }
        if (act === 'confirm') {
            if (!this.active()) return undefined;
            const result = this.checkWork();
            if (!result.ok) return this.reject(result.error);
            this.picked = [];
            music.play('capture');
            return this.controller?.send({ type: 'play', table: result.sets });
        }
        return undefined;
    }

    checkWork() {
        const me = this.view.players[this.view.you];
        const result = checkPlay({ table: this.view.table, hand: this.view.hand, melded: me.melded, newTable: this.work.table });
        if (result.ok) return result;
        // 組にならない組があれば、どの組の何かを出す
        const problem = this.work.table.map(setProblem).find(Boolean);
        return problem ? { ok: false, error: problem } : result;
    }

    // ---- 引っぱる操作 ----

    onPointerDown(event) {
        if (!this.active() || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const el = event.target.closest('#board .tile[data-tile], #hand .tile[data-tile]');
        if (!el) return;
        this.drag = { tile: el.dataset.tile, x: event.clientX, y: event.clientY, moved: false, ghost: null, id: event.pointerId };
        const move = (e) => this.onPointerMove(e);
        const up = (e) => {
            if (e.pointerId !== event.pointerId) return;   // ほかの指では終わらせない
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            this.onPointerUp(e);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    }

    onPointerMove(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.id) return;
        if (!drag.moved) {
            if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START_PX) return;
            drag.moved = true;
            const source = document.querySelector(`.tile[data-tile="${drag.tile}"]`);
            const ghost = source.cloneNode(true);
            ghost.classList.add('ghost');
            ghost.style.width = `${source.offsetWidth}px`;
            ghost.style.height = `${source.offsetHeight}px`;
            document.body.append(ghost);
            drag.ghost = ghost;
            source.classList.add('dragging');
        }
        drag.ghost.style.left = `${event.clientX - drag.ghost.offsetWidth / 2}px`;
        drag.ghost.style.top = `${event.clientY - drag.ghost.offsetHeight - 14}px`;   // 指で隠れないよう、少し上に出す
        const over = this.dropTarget(event);
        document.querySelectorAll('.drop-over').forEach(el => el.classList.remove('drop-over'));
        over?.el.classList.add('drop-over');
    }

    onPointerUp(event) {
        const drag = this.drag;
        if (!drag) return;
        if (!drag.moved) {
            this.drag = null;
            return;
        }
        const target = this.dropTarget(event);
        const tiles = this.picked.includes(drag.tile) ? [...this.picked] : [drag.tile];
        this.cleanupDrag();
        // 引っぱったあとに続けて起きる click は、無視する
        setTimeout(() => { this.drag = null; }, 0);
        // 中断されたときは、動かさない
        if (event.type !== 'pointercancel' && target && this.active()) this.moveTo(tiles, target.target);
        else this.renderPlay();
    }

    dropTarget(event) {
        const ghost = this.drag?.ghost;
        const x = event.clientX;
        const y = event.clientY - (ghost ? ghost.offsetHeight / 2 + 14 : 0);   // タイルの中心で見る
        const stack = document.elementsFromPoint(x, y).filter(el => el !== ghost);
        for (const el of stack) {
            const set = el.closest?.('.set[data-set]');
            if (set) return { el: set, target: { set: Number(set.dataset.set) } };
            const fresh = el.closest?.('.new-set');
            if (fresh) return { el: fresh, target: { newSet: true } };
            const hand = el.closest?.('#hand');
            if (hand) return { el: hand, target: { hand: true } };
        }
        return null;
    }

    cleanupDrag() {
        this.drag?.ghost?.remove();
        document.querySelectorAll('.drop-over, .dragging').forEach(el => el.classList.remove('drop-over', 'dragging'));
    }

    endDrag() {
        this.cleanupDrag();
        this.drag = null;
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const prev = this.view;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        const view = this.view;
        if (prev && view.moves < prev.moves) {
            // 別の対局に替わった
            this.rivalPlaced = new Set();
            this.history = [];
            this.drawn = [];
            this.work = null;
        }
        if (!prev || view.moves !== prev.moves) this.noteRivalMove(view);
        // 引いたばかりのタイルに印を付ける
        if (prev && view.you !== null && view.moves > prev.moves) {
            const before = new Set(prev.hand);
            const added = view.hand.filter(t => !before.has(t));
            if (added.length > 0 && view.lastMove?.seat === view.you) this.drawn = added;
            else if (view.lastMove?.seat === view.you) this.drawn = [];
        }
        // ほかの人の操作の音
        if (prev && view.moves > prev.moves && view.lastMove && view.lastMove.seat !== view.you) {
            music.play(view.lastMove.type === 'play' ? 'notify' : 'draw');
        }
        this.syncWork();
        this.render();
        this.afterRender();
    }

    // 描いたあと：自分の番になったら知らせ、終わっていれば結果を出す
    afterRender() {
        const canAct = this.active();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase !== 'end') this.resultShown = false;
        else if (!this.resultShown) this.showResult();
    }

    // ---- ヒント ----

    showHint() {
        if (!this.active() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        const before = cloneWork(this.work);
        this.work = createWork(this.view);
        if (command.type === 'play') {
            const onTable = new Set(command.table.flat());
            this.work.table = command.table.map(set => [...set]);
            this.work.hand = this.view.hand.filter(t => !onTable.has(t));
        }
        this.remember(before);
        this.picked = [];
        this.hint = { command };
        this.renderPlay();
    }

    // おすすめの操作のボタンに .recommended を付ける。操作や盤面が変わったら消す
    markHint() {
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !this.active();
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        if (!this.hint || !this.active()) return;
        $(`#actions [data-act="${this.hint.command.type === 'draw' ? 'draw' : 'confirm'}"]`)?.classList.add('recommended');
    }

    // ---- 描く ----

    render() {
        if (!this.view) return;
        this.renderTop();
        this.renderSeats();
        this.renderBoard();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 選んだタイルや作業中の場が変わったときに描き直す部分
    renderPlay() {
        this.renderBoard();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const v = this.view;
        $('#round-info').innerHTML = v.phase === 'end' ? '結果' : `山 <b>${v.stockCount}</b>枚`;
    }

    // ほかの人の席：自分の次の番の人から順に並べる
    renderSeats() {
        const v = this.view;
        const you = v.you;
        const n = v.players.length;
        const seats = Array.from({ length: n - 1 }, (_, i) => v.players[(you + 1 + i) % n]);
        $('#seats').dataset.count = String(seats.length);
        $('#seats').innerHTML = seats.map(p => {
            const active = v.phase === 'play' && v.turn === p.id;
            const backs = Array.from({ length: Math.min(p.count, 9) }, () => backHtml()).join('');
            const thinking = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${thinking}<span class="s-score">${p.score}点</span></div>
                <div class="s-line"><span class="s-count">${p.count}枚</span><span class="s-tag ${p.melded ? 'on' : ''}">${p.melded ? '出し済' : '未出し'}</span></div>
                <div class="opp-hand" aria-label="手札 ${p.count}枚">${backs}</div>
            </div>`;
        }).join('');
    }

    renderBoard() {
        const v = this.view;
        const work = this.active() ? this.work : null;
        const sets = work ? work.table : v.table;
        // 印は、場に見えているタイルにだけ付く
        const placed = new Set([...this.rivalPlaced, ...(work ? [] : (v.lastMove?.placed ?? []))]);
        const mineNew = work ? (t) => !work.fixed.has(t) : () => false;
        const html = sets.map((set, i) => {
            const valid = Boolean(analyzeSet(set));
            const values = valuesOf(set);
            const tiles = set.map((tile, j) => {
                const cls = [this.picked.includes(tile) ? 'picked' : '', placed.has(tile) ? 'fresh' : '', mineNew(tile) ? 'mine' : ''].join(' ');
                return tileHtml(tile, { cls, value: tile[0] === 'J' && values ? values[j] : null });
            }).join('');
            return `<div class="set ${valid ? '' : 'bad'} ${work ? 'drop' : ''}" data-set="${i}">${tiles}</div>`;
        }).join('');
        const fresh = work ? '<div class="new-set" role="button" aria-label="新しい組を作る">＋ 新しい組</div>' : '';
        const empty = sets.length === 0 && !work ? '<p class="board-empty">まだ組が出ていません</p>' : '';
        $('#board').className = `board ${work ? 'playable' : ''}`;
        $('#board').innerHTML = `${html}${fresh}${empty}`;
    }

    renderMe() {
        const v = this.view;
        const me = v.players[v.you];
        const work = this.active() ? this.work : null;
        const hand = work ? work.hand : v.hand;
        const active = v.phase === 'play' && v.turn === me.id;
        const changed = work && isChanged(work, v);
        let status = '';
        if (!me.melded && changed) {
            const pts = freshPoints(work);
            status = `<span class="s-status ${pts >= INITIAL_POINTS ? 'ok' : ''}" title="最初の出しは、手札だけで作った組の数字の合計が30点以上">最初の出し <b>${pts}</b>/${INITIAL_POINTS}点</span>`;
        } else if (!me.melded) {
            status = `<span class="s-status" title="最初の出しは、手札だけで作った組の数字の合計が30点以上">最初の出し ${INITIAL_POINTS}点〜</span>`;
        }
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${status}
            <span class="s-dead" title="手札の点（上がれなかったとき、引かれる点）"><b>${hand.length}</b>枚・${handPoints(hand)}点</span>
            <button type="button" class="sort-btn" aria-label="手札の並び">${SORT_MODES[this.settings.sort]}</button>
            <span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const v = this.view;
        const work = this.active() ? this.work : null;
        const hand = sortTiles(work ? work.hand : v.hand, this.settings.sort);
        $('#hand').className = `hand ${work ? 'playable' : ''}`;
        $('#hand').innerHTML = hand.map(tile => tileHtml(tile, {
            cls: [this.picked.includes(tile) ? 'picked' : '', this.drawn.includes(tile) ? 'drawn' : ''].join(' '),
            attrs: work ? 'role="button"' : ''
        })).join('');
    }

    renderActions() {
        const v = this.view;
        if (!v) return;
        let html = '';
        const label = (text, cls = '') => `<span class="act-label ${cls}">${text}</span>`;
        if (this.active()) {
            const changed = isChanged(this.work, v);
            const check = changed ? this.checkWork() : null;
            let text;
            let cls = 'muted';
            if (changed) {
                text = check.ok ? `${check.placed.length}枚を出せます。「確定」で出します` : check.error;
                cls = check.ok ? '' : 'warn';
            } else if (this.picked.length > 0) {
                text = `${this.picked.length}枚を選びました。組を押すと足せます`;
                cls = '';
            } else if (v.lastMove && v.lastMove.seat !== v.you) {
                text = `${escapeHtml(this.moveText(v.lastMove))}。あなたの番です`;
            } else text = 'タイルを選んで、場の組に足すか「新しい組」へ。出せなければ引きます';
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn secondary" data-act="draw" ${changed ? 'disabled' : ''}>${v.stockCount > 0 ? '山から引く' : 'パス'}</button>
                <button class="btn secondary" data-act="undo" ${changed || this.history.length ? '' : 'disabled'}>元に戻す</button>
                <button class="btn primary" data-act="confirm" ${check?.ok ? '' : 'disabled'}>確定</button></div>`;
        } else if (v.phase === 'play' && v.turn !== null) {
            html = label(`${escapeHtml(this.nameOf(v.turn))}の番`, 'muted') + this.lastMoveNote();
        } else if (v.phase === 'end') {
            html = '<div class="act-buttons"><button class="btn secondary" data-act="result">結果</button></div>';
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // 直前の操作の説明
    lastMoveNote() {
        const m = this.view.lastMove;
        if (!m) return '';
        return `<span class="act-label last">${escapeHtml(this.moveText(m))}</span>`;
    }

    moveText(m) {
        const who = this.nameOf(m.seat);
        return m.type === 'play' ? `${who}：${m.placed.length}枚を出しました` : m.type === 'draw' ? `${who}：山から引きました` : `${who}：パスしました`;
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li>${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const first = !this.resultShown;
        this.resultShown = true;
        const { players, you, winners, deltas, reveal } = view;
        const youWon = winners.includes(you);
        if (first) music.play(youWon ? 'win' : 'lose');
        $('#result-title').textContent = winners.length > 1 && winners.length === players.length ? '引き分け' : youWon ? (winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${winners.map(i => players[i].name).join('と')}の勝ち`;
        const out = players.some(p => p.count === 0);
        $('#result-note').textContent = out ? '手札をなくした人が上がり。残った手札の点が引かれ、上がった人がもらいます'
            : winners.length > 1 ? '全員がパスして、手札の点がいちばん少ない人が同点のため、点は動きません'
                : '全員がパスして終わりました。手札の点がいちばん少ない人の勝ちです';
        const order = [...players.keys()].sort((a, b) => deltas[b] - deltas[a]);
        $('#result-list').innerHTML = order.map(seat => {
            const p = players[seat];
            const tiles = reveal[seat].length > 0 ? `<span class="mini-hand">${reveal[seat].map(t => tileHtml(t, { cls: 'mini' })).join('')}</span>` : '';
            const delta = deltas[seat];
            return `<li class="wrap ${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-name">${escapeHtml(seat === you ? 'あなた' : p.name)}</span>
                <span class="${delta > 0 ? 'r-plus' : delta < 0 ? 'r-minus' : 'r-zero'}">${delta > 0 ? `+${delta}` : delta < 0 ? delta : '±0'}</span>
                <span class="r-sub">残った手札 ${reveal[seat].length}枚・${handPoints(reveal[seat])}点</span>${tiles}</li>`;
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
