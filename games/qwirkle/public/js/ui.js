/**
 * 画面（タイトル・ゲーム・シート）
 * 画面はビューだけを見て描く。操作はコントローラーの send() に渡す
 * 置き方：手札を押して選び、光るマスを押す。または、手札から盤へ指で引っぱる。置いたタイルを押すと手札に戻る
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { MIN_PLAYERS, MAX_PLAYERS, normalizeLevel } from './game.js';
import { checkPlacements, keyOf, frontier, generateMoves, HAND_SIZE, END_BONUS } from './board.js';
import { tileDefs, tileGroup, tileSvg } from './art.js';
import { HELP_HTML } from './help.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'qwirkle';

// 自分の直前の手よりあとの、ほかの人の手（古い版のビューで出来事がなければ空）
function movesSinceMine(v) {
    const moves = (v.events ?? []).filter(e => e.type === 'play' || e.type === 'trade' || e.type === 'pass');
    let i = moves.length;
    while (i > 0 && moves[i - 1].seat !== v.you) i--;
    return moves.slice(i);
}

// 点の内訳：できた列の枚数と、クワークルの加点（checkPlacements の結果から。1本だけでクワークルでなければ空）
function breakdown({ lines, qwirkles, score }) {
    if (lines.length < 2 && !qwirkles) return '';
    const parts = lines.map(line => String(line.length));
    const bonus = score - lines.reduce((sum, line) => sum + line.length, 0);
    if (qwirkles) parts.push(`クワークル${bonus}`);
    return `（${parts.join('+')}）`;
}

// 自分の操作の音：並べて決める（点を得る）・交換する（袋に戻して引き直す）・パス
const COMMAND_SOUND = { play: 'gain', trade: 'shuffle', pass: 'select' };

const SETTINGS_KEY = 'qwirkle.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const CELL = 100;
const DRAG_START = 8;   // これだけ指が動いたら、引っぱりとみなす
// 動き（普通の速さでの長さ。部品が速さの設定を掛ける）
const FLY_MS = 420;      // 手札・相手の欄から盤へ
const PLACE_MS = 300;    // 自分が仮置きするとき
const DRAW_MS = 380;     // 袋から手札へ
const STAGGER_MS = 110;  // 何枚も動くときの間

const $ = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ICONS = {
    home: '<svg viewBox="0 0 24 24" class="line-icon"><path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/></svg>',
    hint: '<svg viewBox="0 0 24 24" class="line-icon"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></svg>',
    log: '<svg viewBox="0 0 24 24" class="line-icon"><path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r=".6" fill="currentColor"/><circle cx="4" cy="12" r=".6" fill="currentColor"/><circle cx="4" cy="18" r=".6" fill="currentColor"/></svg>',
    help: '<svg viewBox="0 0 24 24" class="line-icon"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>'
};

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, {});
        return {
            count: Number.isInteger(s.count) && s.count >= MIN_PLAYERS && s.count <= MAX_PLAYERS ? s.count : 2,
            level: normalizeLevel(s.level)
        };
    } catch {
        return { count: 2, level: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.selected = null;     // 選んだ手札の位置
        this.pending = [];        // 置いている途中のタイル：{ x, y, tile, index }（index は手札の位置）
        this.trading = false;     // 交換を選んでいるか
        this.tradeSet = new Set();
        this.resultShown = false;
        this.drag = null;
        $('defs').innerHTML = tileDefs();
        $('home').innerHTML = ICONS.home;
        $('open-help-game').innerHTML = ICONS.help;
        $('hint').innerHTML = ICONS.hint;
        $('open-log').innerHTML = ICONS.log;
        $('title-art').innerHTML = this.titleArt();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。足りない席は CPU
        this.online = new NetplayLobby({
            title: 'クワークル',
            game: 'qwirkle',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.update(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        this.bindTitle();
        this.bindGame();
        document.addEventListener('contextmenu', event => event.preventDefault());
    }

    // タイトルの絵：オレンジの列（横）と、ひし形の列（縦）が交わるところ。どちらもクワークル
    titleArt() {
        const tiles = [0, 1, 2, 3, 4, 5].map(shape => tileGroup(1 * 6 + shape, shape * CELL, 2 * CELL, CELL));
        [0, 2, 1, 3, 4, 5].forEach((color, y) => { if (y !== 2) tiles.push(tileGroup(color * 6 + 2, 2 * CELL, y * CELL, CELL)); });
        return `<svg viewBox="-20 -20 640 640" aria-hidden="true">${tiles.join('')}</svg>`;
    }

    // ---- タイトル ----

    bindTitle() {
        $('count').addEventListener('click', event => {
            const b = event.target.closest('button');
            if (!b) return;
            this.settings.count = Number(b.dataset.count);
            saveSettings(this.settings);
            this.renderTitle();
        });
        $('level').addEventListener('click', event => {
            const b = event.target.closest('button');
            if (!b) return;
            this.settings.level = b.dataset.level;
            saveSettings(this.settings);
            this.renderTitle();
        });
        guardStart($('start'), peekSavedGame, () => this.start());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startWith(saved);
            else {
                notifyBrokenSave();
                this.renderTitle();
            }
        });
        $('open-help-title').addEventListener('click', () => this.openHelp());
        $('online-button').addEventListener('click', () => this.online.open());
    }

    renderTitle() {
        $('count').querySelectorAll('button').forEach(b => b.classList.toggle('on', Number(b.dataset.count) === this.settings.count));
        $('level').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.level === this.settings.level));
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
    }

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.closeSheet();
        this.hideToast();
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
        this.renderTitle();
    }

    start() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = Array.from({ length: count }, (_, i) => (i === 0
            ? { name: currentUser() || 'あなた', isCPU: false }
            : { name: CPU_NAMES[i - 1], isCPU: true, level }));
        clearSavedGame();
        this.startWith({ players, options: {} });
    }

    startWith(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.update(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.toast('続きを読み込めませんでした');
            this.renderTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.resultShown = false;
        this.resetTurn();
        this.closeSheet();
        this.hideToast();
        this.controller = controller;
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.view = null;
        this.update();
    }

    resetTurn() {
        this.selected = null;
        this.pending = [];
        this.trading = false;
        this.tradeSet = new Set();
        this.hinted = false; // ヒントで手を選んだ（決定を光らせる）
    }

    // ---- ゲーム ----

    bindGame() {
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('open-help-game').addEventListener('click', () => this.openHelp());
        $('undo').addEventListener('click', () => {
            this.hinted = false;
            if (this.trading) this.tradeSet.clear();
            else this.pending = [];
            this.selected = null;
            music.play('cancel');
            this.render();
        });
        $('trade').addEventListener('click', () => {
            if (!this.myTurn()) return;
            this.trading = !this.trading;
            music.play(this.trading ? 'select' : 'cancel');
            this.pending = [];
            this.selected = null;
            this.tradeSet = new Set();
            this.render();
        });
        $('commit').addEventListener('click', () => this.commit());
        $('result-open').addEventListener('click', () => this.openResult());
        $('again-board').addEventListener('click', () => this.playAgain());
        $('hint').addEventListener('click', () => this.showHint());
        $('open-log').addEventListener('click', () => this.openLog());
        $('board').addEventListener('click', event => {
            if (this.suppressClick) return;
            const cell = event.target.closest('[data-x]');
            if (cell) {
                this.tapCell(Number(cell.dataset.x), Number(cell.dataset.y));
                return;
            }
            // 光っていないマス：置けない理由を知らせる
            if (this.selected === null || !this.myTurn() || this.trading) return;
            const at = this.cellAt(event.clientX, event.clientY);
            if (at) this.placeAt(this.selected, at.x, at.y);
        });
        $('hand').addEventListener('pointerdown', event => this.pointerDown(event));
        $('overlay').addEventListener('click', event => {
            if (event.target === $('overlay') && this.sheetKind !== 'result') this.closeSheet();
        });
        $('sheet').addEventListener('click', event => {
            const b = event.target.closest('[data-i]');
            if (b) this.sheetHandlers?.[Number(b.dataset.i)]?.();
        });
    }

    // 画面の位置にある盤のマス（盤の外なら null）
    cellAt(clientX, clientY) {
        const svg = $('board').querySelector('svg');
        const matrix = svg?.getScreenCTM();
        const box = $('board').getBoundingClientRect();
        if (!matrix || clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) return null;
        const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
        return { x: Math.floor(point.x / CELL), y: Math.floor(point.y / CELL) };
    }

    playAgain() {
        if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        else this.startSameGame();
    }

    // 端末内の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    startSameGame() {
        if (!loadStartSettings(START_KEY)) return this.start();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.start();
        } finally {
            this.settings = chosen;
        }
    }

    myTurn() {
        const v = this.view;
        return v && v.phase !== 'end' && v.current === v.you;
    }

    update() {
        if (!this.controller) return;
        const v = this.controller.getView();
        const prev = this.view;
        // 描き直す前に、動きの出発点（相手の欄・手札・袋）を測る
        const before = prev && Motion.enabled() ? this.measure() : null;
        this.view = v;
        // 手番が変わったら、置いている途中のものを消す
        // 出し切って終わる手は番の数が進まないので、終局でも消す
        if (!prev || prev.turnNo !== v.turnNo || v.phase === 'end') this.resetTurn();
        this.render();
        if (before) this.animateUpdate(prev, v, before);
        this.playUpdateSound(prev);
        if (v.phase === 'end' && !this.resultShown) {
            this.resultShown = true;
            const controller = this.controller;
            Motion.afterIdle(() => {
                if (this.controller === controller) this.openResult();
            }, 500);
        }
    }

    // ---- 動き ----

    measure() {
        const seats = new Map();
        $('scores').querySelectorAll('.sc[data-seat]').forEach(el => seats.set(Number(el.dataset.seat), Motion.rectOf(el)));
        return { seats, hand: Motion.captureRects($('hand'), '.slot[data-key]', 'key'), bag: Motion.rectOf($('bag')) };
    }

    // 前のビューから増えた出来事（events の seq で見る。手札を出し切って終わる手は turnNo が進まないため）を動かす
    // ほかの人が置いたタイルは、その人の得点の欄から盤のマスへ飛ぶ。自分の手はもう仮置きで盤にあるので、手札の詰め・補充だけ
    animateUpdate(prev, v, before) {
        const lastSeq = Math.max(0, ...(prev.events ?? []).map(e => e.seq));
        const fresh = (v.events ?? []).filter(e => e.seq > lastSeq);
        let settle = 0; // 盤へ飛ぶ動きが終わるまで
        fresh.forEach(e => {
            if (e.type !== 'play' || e.seat === v.you) return;
            const from = before.seats.get(e.seat);
            if (!from) return;
            e.cells.forEach((c, i) => {
                const to = $('board').querySelector(`[data-cell="${c.x},${c.y}"]`);
                const tile = v.board.find(p => p.x === c.x && p.y === c.y)?.tile;
                if (!to || tile == null) return;
                Motion.fly(from, to, { content: tileSvg(tile), hide: to, size: { width: 44, height: 44 }, delay: i * STAGGER_MS, duration: FLY_MS });
                settle = Math.max(settle, i * STAGGER_MS + FLY_MS);
            });
        });
        // 点が変わった人の得点を、タイルが着いたところで目立たせる
        v.players.forEach(p => {
            if (p.score === prev.players[p.id]?.score) return;
            Motion.pulse($('scores').querySelector(`.sc[data-seat="${p.id}"] b`), { delay: settle, scale: 1.35, duration: 360 });
        });
        const mine = fresh.find(e => e.seat === v.you && (e.type === 'play' || e.type === 'trade'));
        if (mine) this.animateHand(prev, v, before, mine.type === 'play' ? mine.cells.length : mine.count);
    }

    // 自分の手札：残ったタイルは左へ詰め（FLIP）、引いたタイルは袋から飛んでくる
    animateHand(prev, v, before, removed) {
        const oldHand = prev.players[prev.you]?.hand ?? [];
        const hand = v.players[v.you]?.hand ?? [];
        const kept = Math.max(0, oldHand.length - removed);
        // 残ったタイルは、前の手札の並びのまま前に詰まる。同じタイルが2枚あっても見た目は同じなので、前から順に合わせる
        const slots = [...$('hand').querySelectorAll('.slot[data-key]')];
        let from = 0;
        slots.forEach((slot, j) => {
            if (j >= kept) {
                slot.dataset.key = `new-${j}`;
                return;
            }
            while (from < oldHand.length && oldHand[from] !== hand[j]) from++;
            slot.dataset.key = String(from++);
        });
        Motion.flipFrom(before.hand, $('hand'), '.slot[data-key]', 'key', { duration: 300, enter: null });
        if (!before.bag) return;
        slots.slice(kept, hand.length).forEach((slot, i) => {
            Motion.fly(before.bag, slot, { content: tileSvg(hand[kept + i]), hide: slot, size: { width: 40, height: 40 }, delay: 120 + i * 90, duration: DRAW_MS });
        });
    }

    // 自分が仮置きしたタイルを、手札（または引っぱっていた位置）からマスへ飛ばす。from は描き直す前に測った位置
    flyPending(placed) {
        placed.forEach(({ x, y, tile, from }, i) => {
            const to = $('board').querySelector(`g[data-x="${x}"][data-y="${y}"]`);
            if (from && to) Motion.fly(from, to, { content: tileSvg(tile), hide: to, delay: i * STAGGER_MS, duration: PLACE_MS });
        });
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners(v.winners, v.you, v.players.length) });
    }

    // 1回の更新に1つの音。自分の手の音は send で鳴らす。CPU の手は知らせ、自分の番になったらチャイム
    playUpdateSound(prev) {
        const v = this.view;
        if (!prev) return;
        if (v.phase === 'end') {
            if (prev.phase !== 'end') {
                music.play(!v.winners.includes(v.you) ? 'lose' : v.winners.length > 1 ? 'notify' : 'win');
                this.recordLocalResult(v);
            }
            return;
        }
        if (this.sending) return;
        const wasMine = prev.phase !== 'end' && prev.current === prev.you;
        music.play(this.myTurn() && !wasMine ? 'turn' : 'notify');
    }

    send(command) {
        this.sending = true;
        const ok = this.controller.send(command);
        this.sending = false;
        if (ok && this.view.phase !== 'end') music.play(COMMAND_SOUND[command.type] ?? 'place');
        return ok;
    }

    boardMap() {
        return new Map(this.view.board.map(p => [keyOf(p.x, p.y), p.tile]));
    }

    myHand() {
        return this.view.players[this.view.you].hand ?? [];
    }

    // 選んだタイルを置けるマス
    targets(tile) {
        const board = this.boardMap();
        const temp = new Map(board);
        this.pending.forEach(p => temp.set(keyOf(p.x, p.y), p.tile));
        const cells = temp.size ? frontier(temp) : [{ x: 0, y: 0 }];
        return cells.filter(c => checkPlacements(board, [...this.pending, { x: c.x, y: c.y, tile }], { partial: true }).ok);
    }

    // 置いている途中のタイルを決めたときの結果
    pendingResult() {
        if (!this.pending.length) return null;
        return checkPlacements(this.boardMap(), this.pending, { firstSize: this.view.firstSize });
    }

    render() {
        const v = this.view;
        if (!v) return;
        // 得点の欄
        $('scores').innerHTML = v.players.map(p => `<div data-seat="${p.id}" class="sc${p.id === v.current && v.phase !== 'end' ? ' cur' : ''}${v.winners.includes(p.id) ? ' win' : ''}">`
            + `<span class="sc-name">${escapeHtml(p.name)}</span><b>${p.score}</b><small>${p.handCount}枚</small></div>`).join('');
        $('bag').innerHTML = `<span class="bag-icon"></span>${v.bagCount}`;
        this.renderBoard();
        this.renderHand();
        // 状態の欄と、ボタン
        const mine = this.myTurn();
        const result = this.pendingResult();
        let status = '';
        if (v.phase === 'end') status = '';
        else if (!mine) status = `${escapeHtml(v.players[v.current].name)}の番`;
        else if (this.trading) status = this.tradeSet.size > v.bagCount ? `袋には${v.bagCount}枚しかありません` : '交換するタイルを選ぶ';
        else if (this.pending.length) status = result.ok ? `${result.score}点${breakdown(result)}${result.qwirkles ? '・クワークル！' : ''}` : result.error;
        else if (this.noTarget) status = 'このタイルを置ける場所はありません';
        else if (v.firstSize) status = `最初は、そろった${v.firstSize}枚の組を置く`;
        else if (!this.canPlay()) status = v.bagCount === 0 ? '置けるタイルがありません' : '置けないので、交換します';
        const last = v.lastMove && !this.pending.length && !this.trading ? this.lastText(v) : '';
        $('status').innerHTML = status || last;
        $('undo').disabled = !mine || (this.trading ? !this.tradeSet.size : !this.pending.length);
        $('trade').disabled = !mine || !!v.firstSize || v.bagCount === 0;
        $('trade').classList.toggle('on', this.trading);
        $('hint').disabled = !mine;
        $('hint').hidden = Boolean(this.controller?.isOnline) || v.phase === 'end'; // ヒントはローカル対戦だけ
        // 終局のあと：結果の窓を閉じて盤を見ても、結果ともう一度に戻れる
        const over = v.phase === 'end';
        document.querySelector('#screen-game .actions').classList.toggle('ended', over);
        ['undo', 'trade', 'commit'].forEach(id => { $(id).hidden = over; });
        $('result-open').hidden = !over;
        $('again-board').hidden = !over || Boolean(this.controller?.lobby?.spectator);
        const commit = $('commit');
        commit.classList.toggle('suggested', mine && this.hinted);
        if (this.trading) {
            commit.textContent = this.tradeSet.size ? `${this.tradeSet.size}枚を交換` : '交換';
            commit.disabled = !mine || !this.tradeSet.size || this.tradeSet.size > v.bagCount;
        } else if (mine && !this.pending.length && v.bagCount === 0 && !this.canPlay()) {
            commit.textContent = 'パス';
            commit.disabled = false;
        } else {
            commit.textContent = result?.ok ? `決定 +${result.score}` : '決定';
            commit.disabled = !mine || !result?.ok;
        }
    }

    canPlay() {
        return generateMoves(this.boardMap(), this.myHand(), { firstSize: this.view.firstSize }).length > 0;
    }

    lastText(v) {
        const others = movesSinceMine(v);
        if (others.length > 1) {
            return others.map(e => {
                const what = e.type === 'play' ? `+${e.score}${e.qwirkles ? '！' : ''}` : e.type === 'trade' ? `${e.count}枚交換` : 'パス';
                return `${escapeHtml(v.players[e.seat].name)} ${what}`;
            }).join('・');
        }
        const m = v.lastMove;
        const name = escapeHtml(v.players[m.seat].name);
        if (m.type === 'play') return `${name}：${m.count}枚 +${m.score}点${m.qwirkles ? '（クワークル！）' : ''}`;
        if (m.type === 'trade') return `${name}：${m.count}枚交換`;
        return `${name}：パス`;
    }

    renderBoard() {
        const v = this.view;
        const mine = this.myTurn() && !this.trading;
        const hand = this.myHand();
        const targets = mine && this.selected !== null ? this.targets(hand[this.selected]) : [];
        this.noTarget = mine && this.selected !== null && !targets.length;
        const others = movesSinceMine(v);
        const cells = others.length ? others.flatMap(e => e.cells ?? []) : v.lastMove?.cells ?? [];
        const lastCells = new Set(cells.map(c => keyOf(c.x, c.y)));
        // 盤の広さ：タイル・置いている途中・置ける場所が全部入るように、縮尺を自動で合わせる
        const all = [...v.board, ...this.pending, ...targets];
        if (!all.length) all.push({ x: 0, y: 0 });
        let minX = Math.min(...all.map(c => c.x)) - 1;
        let maxX = Math.max(...all.map(c => c.x)) + 1;
        let minY = Math.min(...all.map(c => c.y)) - 1;
        let maxY = Math.max(...all.map(c => c.y)) + 1;
        // 小さいうちは広げすぎない（最低 5×5 マス）
        const grow = (lo, hi, min) => {
            const span = hi - lo + 1;
            if (span >= min) return [lo, hi];
            const add = min - span;
            return [lo - Math.floor(add / 2), hi + Math.ceil(add / 2)];
        };
        [minX, maxX] = grow(minX, maxX, 5);
        [minY, maxY] = grow(minY, maxY, 5);
        const parts = [];
        // 置ける場所
        targets.forEach(c => parts.push(`<rect class="target" data-x="${c.x}" data-y="${c.y}" x="${c.x * CELL + 4}" y="${c.y * CELL + 4}" width="${CELL - 8}" height="${CELL - 8}" rx="12"/>`));
        v.board.forEach(p => parts.push(`<g data-cell="${p.x},${p.y}">${tileGroup(p.tile, p.x * CELL, p.y * CELL, CELL, lastCells.has(keyOf(p.x, p.y)) ? 'last' : '')}</g>`));
        this.pending.forEach(p => parts.push(`<g data-x="${p.x}" data-y="${p.y}">${tileGroup(p.tile, p.x * CELL, p.y * CELL, CELL, 'pending')}</g>`));
        const w = (maxX - minX + 1) * CELL;
        const h = (maxY - minY + 1) * CELL;
        $('board').innerHTML = `<svg class="board-svg" viewBox="${minX * CELL} ${minY * CELL} ${w} ${h}" preserveAspectRatio="xMidYMid meet">`
            + `<rect class="board-bg" x="${minX * CELL}" y="${minY * CELL}" width="${w}" height="${h}"/>${parts.join('')}</svg>`;
    }

    renderHand() {
        const hand = this.myHand();
        const used = new Set(this.pending.map(p => p.index));
        const mine = this.myTurn();
        const slots = [];
        for (let i = 0; i < HAND_SIZE; i++) {
            if (i >= hand.length) {
                slots.push(`<div class="slot empty" data-key="${i}"></div>`);
                continue;
            }
            const cls = ['slot', used.has(i) ? 'used' : '', this.selected === i ? 'sel' : '', this.tradeSet.has(i) ? 'trade' : '', mine ? '' : 'wait'].join(' ');
            slots.push(`<button class="${cls}" data-i="${i}" data-key="${i}" aria-label="タイル${i + 1}">${used.has(i) ? '' : tileSvg(hand[i])}</button>`);
        }
        $('hand').innerHTML = slots.join('');
    }

    // ---- ヒント・履歴 ----

    // おすすめの手を、そのまま選んだ状態にする（置く手は仮置き、交換は交換するタイルを選ぶ）。「決定」を押せば打てる
    showHint() {
        if (!this.myTurn()) return;
        const command = this.controller.suggest();
        if (!command) return;
        const slotRects = Motion.captureRects($('hand'), '.slot[data-i]', 'i');
        this.resetTurn();
        const hand = this.myHand();
        const take = (tile, used) => {
            const i = hand.findIndex((t, k) => t === tile && !used.has(k));
            used.add(i);
            return i;
        };
        if (command.type === 'play') {
            const used = new Set();
            this.pending = command.placements.map(p => ({ ...p, index: take(p.tile, used) }));
        } else if (command.type === 'trade') {
            this.trading = true;
            const used = new Set();
            command.tiles.forEach(t => take(t, used));
            this.tradeSet = used;
        }
        this.hinted = true;
        music.play('select');
        this.render();
        this.flyPending(this.pending.map(p => ({ ...p, from: slotRects.get(String(p.index)) })));
    }

    openLog() {
        const logs = this.view?.logs ?? [];
        const html = logs.length
            ? `<ol class="log-list">${[...logs].reverse().map(l => `<li${l.head ? ' class="head"' : ''}>${escapeHtml(l.text)}</li>`).join('')}</ol>`
            : '<p class="sheet-text">まだ何も起きていません</p>';
        this.openSheet({ title: '履歴', html, buttons: [{ label: '閉じる', primary: true, run: () => {} }] });
    }

    // ---- 操作 ----

    tapHand(i) {
        if (!this.myTurn()) return;
        this.hinted = false;
        if (this.pending.some(p => p.index === i)) return;
        if (this.trading) {
            if (this.tradeSet.has(i)) this.tradeSet.delete(i);
            else this.tradeSet.add(i);
        } else {
            this.selected = this.selected === i ? null : i;
        }
        music.play('select');
        this.render();
    }

    tapCell(x, y) {
        if (!this.myTurn() || this.trading) return;
        this.hinted = false;
        // 置いている途中のタイルを押したら、手札に戻す
        const k = this.pending.findIndex(p => p.x === x && p.y === y);
        if (k >= 0) {
            this.pending.splice(k, 1);
            music.play('cancel');
            this.render();
            return;
        }
        if (this.selected === null) return;
        this.placeAt(this.selected, x, y);
    }

    // from：飛び立つ位置（引っぱっていた位置）。省くと手札のその位置から
    placeAt(index, x, y, from = null) {
        const tile = this.myHand()[index];
        if (!this.targets(tile).some(c => c.x === x && c.y === y)) {
            music.play('error');
            const check = checkPlacements(this.boardMap(), [...this.pending, { x, y, tile }], { partial: true, firstSize: this.view.firstSize });
            this.toast(check.error ?? '光っているマスに置きます');
            return false;
        }
        const start = from ?? Motion.rectOf($('hand').querySelector(`[data-i="${index}"]`));
        this.pending.push({ x, y, tile, index });
        music.play('place');
        this.selected = null;
        this.render();
        this.flyPending([{ x, y, tile, from: start }]);
        return true;
    }

    commit() {
        const v = this.view;
        if (!this.myTurn()) return;
        if (this.trading) {
            const hand = this.myHand();
            this.send({ type: 'trade', tiles: [...this.tradeSet].map(i => hand[i]) });
            return;
        }
        if (!this.pending.length && v.bagCount === 0 && !this.canPlay()) {
            this.send({ type: 'pass' });
            return;
        }
        if (!this.pendingResult()?.ok) {
            music.play('error');
            return;
        }
        this.send({ type: 'play', placements: this.pending.map(({ x, y, tile }) => ({ x, y, tile })) });
    }

    // 手札を押す（そのまま離せば選ぶ、動かせば盤へ引っぱる）
    // 引っぱっている間は手札を描き直さない（押した要素が作り直されると、指の動きを受け取れなくなる）。動きは window で受ける
    pointerDown(event) {
        const slot = event.target.closest('[data-i]');
        if (!slot || !this.myTurn() || this.trading) {
            if (slot && this.trading) this.tapHand(Number(slot.dataset.i));
            return;
        }
        const index = Number(slot.dataset.i);
        if (this.pending.some(p => p.index === index)) return;
        const start = { x: event.clientX, y: event.clientY };
        const id = event.pointerId;
        let dragging = false;
        const ghost = $('drag');
        const move = (e) => {
            if (e.pointerId !== id) return;
            if (!dragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_START) {
                dragging = true;
                this.selected = index;
                this.renderBoard();
                slot.classList.add('sel');
                ghost.innerHTML = tileSvg(this.myHand()[index]);
                ghost.hidden = false;
            }
            if (dragging) ghost.style.transform = `translate(${e.clientX - 28}px, ${e.clientY - 70}px)`;
        };
        const up = (e) => {
            if (e.pointerId !== id) return;
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            const ghostRect = dragging ? Motion.rectOf(ghost) : null;
            ghost.hidden = true;
            // 指を取り上げられたときは、選びも置きもしない
            if (e.type === 'pointercancel') {
                if (dragging) this.selected = null;
                this.render();
                return;
            }
            if (!dragging) {
                this.tapHand(index);
                return;
            }
            // 指の少し上（タイルの見えている位置）のマスに置く
            const target = this.cellAt(e.clientX, e.clientY - 42);
            if (!target || !this.placeAt(index, target.x, target.y, ghostRect)) {
                this.selected = null;
                this.render();
            }
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    }

    // ---- シート ----

    openHelp() {
        this.openSheet({ title: '遊び方', html: HELP_HTML, buttons: [{ label: '閉じる', run: () => this.closeSheet() }] });
    }

    openResult() {
        const v = this.view;
        const ranked = [...v.players].sort((a, b) => b.score - a.score);
        const won = v.winners.includes(v.you);
        const out = v.players.find(p => p.handCount === 0);
        const reason = v.endReason === 'out' ? (out ? `${escapeHtml(out.name)}が手札を出し切りました（+${END_BONUS}点）` : '手札を出し切った人が出ました') : '誰も置けなくなりました';
        const rows = ranked.map(p => `<tr class="${v.winners.includes(p.id) ? 'win' : ''}"><td>${escapeHtml(p.name)}</td><td>${p.score}点</td></tr>`).join('');
        this.openSheet({
            kind: 'result',
            title: won ? (v.winners.length > 1 ? (v.winners.length === v.players.length ? '引き分け' : '同点で1位') : 'あなたの勝ち') : v.winners.length > 1 && v.winners.length === v.players.length ? '引き分け' : `${v.winners.map(i => escapeHtml(v.players[i].name)).join('・')}の勝ち`,
            html: `<p class="sheet-text">${reason}</p><table class="score-table">${rows}</table>`,
            buttons: [
                // オンラインは、ロビーを出し、ホストの「もう一度」で再戦する
                { label: 'もう一度', primary: true, run: () => this.playAgain() },
                { label: '盤を見る', run: () => {} },
                { label: 'ホーム', run: () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()) }
            ]
        });
    }

    openSheet({ kind = 'info', title, html, buttons = [] }) {
        this.sheetKind = kind;
        $('sheet-title').textContent = title;
        $('sheet-body').innerHTML = html;
        $('sheet-buttons').innerHTML = buttons.map((b, i) => `<button class="btn ${b.primary ? 'primary' : 'secondary'}" data-i="${i}">${b.label}</button>`).join('');
        this.sheetHandlers = buttons.map(b => () => {
            this.closeSheet();
            b.run();
        });
        $('overlay').hidden = false;
        $('sheet-body').scrollTop = 0;
    }

    closeSheet() {
        this.sheetKind = null;
        $('overlay').hidden = true;
    }

    hideToast() {
        clearTimeout(this.toastTimer);
        $('toast').classList.remove('show');
    }

    toast(message) {
        const el = $('toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
