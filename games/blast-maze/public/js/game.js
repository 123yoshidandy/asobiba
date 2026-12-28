/**
 * 爆破迷路のルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。盤は横 11・縦 13 のマス。プレイヤーはマスからマスへ歩き、爆弾を置いて壁を壊す
 * 操作（applyCommand）：{ type: 'move', seat, dir }（dir：0 止まる・1 上・2 右・3 下・4 左）／{ type: 'bomb', seat }
 * 乱数は seed から作る（壁の並び・CPU の迷い）。同じ seed と同じ操作なら、必ず同じ試合になる
 */

import { nextRandom } from './random.js';
import { decide } from './cpu-player.js';
import { createNormalizeLevel, CPU_LEVEL_LABELS } from './cpu-levels.js';

export const normalizeLevel = createNormalizeLevel();
export const LEVEL_LABELS = CPU_LEVEL_LABELS;
export const FPS = 60;
export const COLS = 11;
export const ROWS = 13;
export const CELLS = COLS * ROWS;
export const EMPTY = 0;
export const SOLID = 1;
export const SOFT = 2;
export const FUSE = 150;               // 爆弾が爆発するまで
export const FLAME = 30;               // 爆風が残る時間
export const SHRINK_AT = 60 * FPS;     // ここから盤が外側から狭くなる
export const SHRINK_EVERY = 24;
export const PLAYER_COUNTS = [1, 2, 3, 4];     // 1人は CPU が相手。オンラインは2〜4人
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const MAX_FOES = 3;
export const DIRS = [null, [0, -1], [1, 0], [0, 1], [-1, 0]];
const BASE_MOVE = 14;                  // 1マス歩く刻みの数
const MAX_BOMBS = 5;
const MAX_RANGE = 6;
const MAX_SPEED = 3;
const SPAWNS = [[0, 0], [COLS - 1, ROWS - 1], [COLS - 1, 0], [0, ROWS - 1]];
export const COLOR_NAMES = ['赤', '青', '緑', '黄'];

export const cellOf = (x, y) => y * COLS + x;
export const xOf = (cell) => cell % COLS;
export const yOf = (cell) => Math.floor(cell / COLS);
export const normalizeFoes = (n) => ([1, 2, 3].includes(Number(n)) ? Number(n) : 2);
export const moveTicks = (p) => BASE_MOVE - p.speed * 2;
// 爆風や壁の当たりを調べるマス（歩いている途中は、半分を越えたら行き先）
export const posCell = (p) => (p.to !== null && p.t * 2 >= moveTicks(p) ? p.to : p.cell);
export const bombAt = (state, cell) => state.bombs.find(b => b.cell === cell);

export function neighbor(cell, dir) {
    const x = xOf(cell) + DIRS[dir][0];
    const y = yOf(cell) + DIRS[dir][1];
    return x < 0 || x >= COLS || y < 0 || y >= ROWS ? -1 : cellOf(x, y);
}

export const passable = (state, cell) => cell >= 0 && state.grid[cell] === EMPTY && !bombAt(state, cell);

// 爆弾の爆風が届くマス。壁で止まり、こわれる壁と別の爆弾は、そのマスまで届く
export function blastCells(state, bomb) {
    const cells = [bomb.cell];
    for (let dir = 1; dir <= 4; dir++) {
        let c = bomb.cell;
        for (let i = 0; i < bomb.range; i++) {
            c = neighbor(c, dir);
            if (c < 0 || state.grid[c] === SOLID) break;
            cells.push(c);
            if (state.grid[c] === SOFT || bombAt(state, c)) break;
        }
    }
    return cells;
}

// 盤が狭くなる順（外側の輪から時計回り。はじめから壁のマスは除く）
export const SHRINK_ORDER = (() => {
    const order = [];
    let left = 0, top = 0, right = COLS - 1, bottom = ROWS - 1;
    while (left <= right && top <= bottom) {
        for (let x = left; x <= right; x++) order.push(cellOf(x, top));
        for (let y = top + 1; y <= bottom; y++) order.push(cellOf(right, y));
        if (top < bottom) for (let x = right - 1; x >= left; x--) order.push(cellOf(x, bottom));
        if (left < right) for (let y = bottom - 1; y > top; y--) order.push(cellOf(left, y));
        left++; top++; right--; bottom--;
    }
    return order.filter(c => !(xOf(c) % 2 === 1 && yOf(c) % 2 === 1));
})();

function makeBoard(seed) {
    let rng = seed >>> 0;
    const random = () => { const r = nextRandom(rng); rng = r.state; return r.value; };
    const grid = new Array(CELLS).fill(EMPTY);
    const hidden = {};
    // 4つの出発点とその隣は空けておく
    const open = new Set();
    for (const [x, y] of SPAWNS) {
        const cell = cellOf(x, y);
        open.add(cell);
        for (let dir = 1; dir <= 4; dir++) open.add(neighbor(cell, dir));
    }
    for (let c = 0; c < CELLS; c++) {
        if (xOf(c) % 2 === 1 && yOf(c) % 2 === 1) grid[c] = SOLID;
        else if (!open.has(c) && random() < 0.72) {
            grid[c] = SOFT;
            const r = random();
            if (r < 0.34) hidden[c] = r < 0.14 ? 'bomb' : r < 0.28 ? 'fire' : 'speed';
        }
    }
    return { grid, hidden };
}

// players：[{ name, isCPU, level }]（省略すると、自分1人と CPU foes 人）。solo：自分（席0）が倒れたら終わる
export function createGame({ seed = 1, level = 'normal', foes = 2, players = null } = {}) {
    const lv = normalizeLevel(level);
    const list = players ?? [
        { name: 'あなた', isCPU: false },
        ...Array.from({ length: normalizeFoes(foes) }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }))
    ];
    const { grid, hidden } = makeBoard(seed);
    return {
        version: 1,
        seed: seed >>> 0,
        level: lv,
        solo: !players,
        frame: 0,
        phase: 'play',
        winner: null,
        grid,
        hidden,
        items: {},
        bombs: [],
        flames: [],
        shrunk: 0,
        players: list.slice(0, MAX_PLAYERS).map((p, i) => ({
            name: String(p.name), isCPU: Boolean(p.isCPU), level: normalizeLevel(p.level ?? lv),
            cell: cellOf(...SPAWNS[i]), to: null, t: 0, dir: 0, want: 0, face: 3,
            alive: true, maxBombs: 1, range: 2, speed: 0, think: 0
        })),
        log: []
    };
}

export const foesOf = (state) => state.players.length - 1;

function placeBomb(state, seat) {
    const p = state.players[seat];
    const cell = posCell(p);
    if (!p.alive || bombAt(state, cell) || state.grid[cell] !== EMPTY) return false;
    if (state.bombs.filter(b => b.owner === seat).length >= p.maxBombs) return false;
    state.bombs.push({ cell, owner: seat, fuse: FUSE, range: p.range });
    return true;
}

function setDir(state, p, dir) {
    p.dir = dir;
    if (!dir) return;
    p.want = dir;
    p.face = dir;
    // 歩いている途中の逆向きは、その場で引き返す
    if (p.to !== null && neighbor(p.to, dir) === p.cell) {
        const back = p.cell;
        if (bombAt(state, back) && p.t * 2 >= moveTicks(p)) return;
        p.cell = p.to;
        p.to = back;
        p.t = moveTicks(p) - p.t;
        p.want = 0;
    }
}

export function applyCommand(state, command) {
    const p = state.players?.[command?.seat];
    if (state.phase !== 'play' || !p || !p.alive || p.isCPU) return false;
    if (command.type === 'move') {
        if (!Number.isInteger(command.dir) || command.dir < 0 || command.dir > 4) return false;
        if (command.dir === p.dir) return true;
        setDir(state, p, command.dir);
        state.log.push([state.frame, command.seat, command.dir]);
        return true;
    }
    if (command.type === 'bomb') {
        if (!placeBomb(state, command.seat)) return false;
        state.log.push([state.frame, command.seat, 5]);
        return true;
    }
    return false;
}

function walk(state, p) {
    if (p.to !== null) {
        p.t++;
        if (p.t < moveTicks(p)) return;
        p.cell = p.to;
        p.to = null;
        p.t = 0;
    }
}

function startMove(state, p) {
    const dir = p.want || p.dir;
    p.want = 0;
    if (p.to !== null || !dir) return;
    p.face = dir;
    const next = neighbor(p.cell, dir);
    if (passable(state, next)) {
        p.to = next;
        p.t = 0;
    }
}

function pickUp(state, p, emit) {
    const cell = posCell(p);
    const item = state.items[cell];
    if (!item) return;
    delete state.items[cell];
    if (item === 'bomb') p.maxBombs = Math.min(MAX_BOMBS, p.maxBombs + 1);
    else if (item === 'fire') p.range = Math.min(MAX_RANGE, p.range + 1);
    else p.speed = Math.min(MAX_SPEED, p.speed + 1);
    // 歩く速さが変わっても、途中の位置が行き過ぎないようにする
    p.t = Math.min(p.t, moveTicks(p) - 1);
    emit({ type: 'item', item, seat: state.players.indexOf(p) });
}

function explode(state, emit) {
    const queue = state.bombs.filter(b => b.fuse <= 0 || state.flames.some(f => f.cell === b.cell));
    if (!queue.length) return;
    const burnt = new Set();
    const broken = new Set();
    for (let i = 0; i < queue.length; i++) {
        for (const c of blastCells(state, queue[i])) {
            burnt.add(c);
            if (state.grid[c] === SOFT) broken.add(c);
            const other = bombAt(state, c);
            if (other && !queue.includes(other)) queue.push(other);
        }
    }
    state.bombs = state.bombs.filter(b => !queue.includes(b));
    for (const c of burnt) {
        delete state.items[c];
        const flame = state.flames.find(f => f.cell === c);
        if (flame) flame.t = FLAME;
        else state.flames.push({ cell: c, t: FLAME });
    }
    for (const c of broken) {
        state.grid[c] = EMPTY;
        if (state.hidden[c]) {
            state.items[c] = state.hidden[c];
            delete state.hidden[c];
        }
    }
    emit({ type: 'blast', broken: broken.size });
}

// by：何で倒れたか（'blast'：爆風、'wall'：狭まる壁）
function kill(state, p, emit, by = 'blast') {
    if (!p.alive) return;
    p.alive = false;
    p.to = null;
    p.t = 0;
    emit({ type: 'down', seat: state.players.indexOf(p), by });
}

// 次に壁になるマスと、その時刻（刻み）。ないときは null
export function nextShrink(state, skip = 0) {
    const i = state.shrunk + skip;
    return i >= SHRINK_ORDER.length ? null : { cell: SHRINK_ORDER[i], frame: SHRINK_AT + i * SHRINK_EVERY };
}

function shrink(state, emit) {
    const next = nextShrink(state);
    if (!next || state.frame < next.frame) return;
    const c = next.cell;
    state.shrunk++;
    if (state.shrunk === 1) emit({ type: 'shrink' });
    for (const p of state.players) {
        if (!p.alive) continue;
        if (posCell(p) === c) {
            p.cell = c;
            kill(state, p, emit, 'wall');
        } else if (p.to === c) {
            p.to = null;
            p.t = 0;
        } else if (p.cell === c && p.to !== null) {
            p.cell = p.to;
            p.to = null;
            p.t = 0;
        }
    }
    state.grid[c] = SOLID;
    delete state.items[c];
    delete state.hidden[c];
    state.bombs = state.bombs.filter(b => b.cell !== c);
    state.flames = state.flames.filter(f => f.cell !== c);
}

function judge(state, emit) {
    const alive = state.players.map((p, i) => (p.alive ? i : -1)).filter(i => i >= 0);
    const lost = state.solo && !state.players[0].alive;
    if (alive.length > 1 && !lost) return;
    state.phase = 'over';
    // -1 は引き分け（同時に全員が倒れた）
    state.winner = alive.length ? alive[0] : -1;
    emit({ type: 'over', winner: state.winner });
}

const NOOP = () => {};

export function step(state, emit = NOOP) {
    if (state.phase !== 'play') return state;
    state.frame++;
    for (const f of state.flames) f.t--;
    state.flames = state.flames.filter(f => f.t > 0);
    for (const b of state.bombs) b.fuse--;
    for (let seat = 0; seat < state.players.length; seat++) {
        const p = state.players[seat];
        if (!p.alive) continue;
        walk(state, p);
        if (p.isCPU && p.to === null && state.frame >= p.think) {
            const choice = decide(state, seat);
            p.think = state.frame + choice.wait;
            p.dir = 0;
            p.want = choice.dir;
            if (choice.bomb && placeBomb(state, seat)) emit({ type: 'bomb', seat });
        }
        startMove(state, p);
        pickUp(state, p, emit);
    }
    explode(state, emit);
    shrink(state, emit);
    for (const p of state.players) {
        if (p.alive && state.flames.some(f => f.cell === posCell(p))) kill(state, p, emit);
    }
    judge(state, emit);
    return state;
}

export function advanceTo(state, frame, emit) {
    while (state.phase === 'play' && state.frame < frame) step(state, emit);
    return state;
}

// 記録（[刻み, 席, 0〜4 は向き・5 は爆弾]）から、同じ試合を作り直す
export function replay(start, log, until) {
    const state = createGame({
        seed: start.seed, level: start.level, foes: foesOf(start),
        players: start.solo ? null : start.players.map(p => ({ name: p.name, isCPU: p.isCPU, level: p.level }))
    });
    let i = 0;
    while (state.phase === 'play' && state.frame <= until) {
        while (i < log.length && log[i][0] === state.frame) {
            const [, seat, code] = log[i++];
            applyCommand(state, code === 5 ? { type: 'bomb', seat } : { type: 'move', seat, dir: code });
        }
        if (state.frame === until) break;
        step(state);
    }
    return state;
}

// 途中の保存を読み直す。壊れていれば null
export function restore(data) {
    if (data?.version !== 1 || data.phase !== 'play' || !Array.isArray(data.grid) || data.grid.length !== CELLS
        || !Array.isArray(data.players) || data.players.length < MIN_PLAYERS || !Array.isArray(data.log)
        || !Array.isArray(data.bombs) || !Array.isArray(data.flames) || !data.items || !data.hidden) return null;
    return structuredClone(data);
}

export const outcomeOf = (state) => ({
    won: state.winner === 0,
    draw: state.winner === -1,
    score: state.winner === 0 ? Math.max(1, Math.round(10000 / (state.frame / FPS))) : 0
});
