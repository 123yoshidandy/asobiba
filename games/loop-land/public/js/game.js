/**
 * ぐるり陣地のルール（DOM に触れない）
 * 60分の1秒の固定の刻みで進め、MOVE_TICKS 刻みごとに全員が同時に1マス進む（これを「1歩」と呼ぶ）
 * 盤は 64×64。owner[マス] は陣地の持ち主、trail[マス] は引いている線の持ち主（どちらも 0 はなし、席番号+1）
 * 操作（applyCommand）：{ type: 'turn', seat, dir }（dir：1 上・2 右・3 下・4 左）。次の2回分まで覚える
 * 乱数は seed から作る。同じ seed と同じ操作なら、必ず同じ試合になる
 */

import { decide } from './cpu-player.js';
import { createNormalizeLevel, CPU_LEVEL_LABELS } from './cpu-levels.js';
import { SIZE, CELLS, DIRS, cellOf, xOf, yOf, inside, opposite, random } from './board.js';

export { SIZE, CELLS, DIRS, cellOf, xOf, yOf, inside, opposite, random };

export const normalizeLevel = createNormalizeLevel();
export const LEVEL_LABELS = CPU_LEVEL_LABELS;
export const FPS = 60;
export const MOVE_TICKS = 8;
export const SEATS = 6;
export const RESPAWN = 2 * FPS;
export const TIME_LIMIT = 180 * FPS;
export const START_SIZE = 5;
export const QUEUE_MAX = 2;
export const MODES = ['survive', 'timed'];
export const MODE_LABELS = Object.freeze({ survive: 'やられるまで', timed: '3分勝負' });

// はじめの陣地の中心（互いに離れた6か所。seed で少しずらす）
const ANCHORS = [[11, 11], [32, 9], [53, 13], [10, 51], [31, 54], [52, 50]];

export const normalizeMode = (mode) => (MODES.includes(mode) ? mode : 'survive');
export const percent = (area) => Math.floor(area * 1000 / CELLS) / 10;
export const nameOf = (seat) => (seat === 0 ? 'あなた' : `CPU${seat}`);

const NOOP = () => {};

function newPlayer(seat, level, isCPU) {
    return {
        seat, level, isCPU, alive: false, wait: 0,
        x: 0, y: 0, px: 0, py: 0, dir: 2,
        queue: [], trail: [], area: 0, best: 0, kills: 0, death: null, ai: null
    };
}

// size×size の空きに陣地を置いて出る
function place(state, p, cx, cy, size) {
    const half = (size - 1) >> 1;
    for (let y = cy - half; y <= cy + half; y++) {
        for (let x = cx - half; x <= cx + half; x++) state.owner[cellOf(x, y)] = p.seat + 1;
    }
    const dx = SIZE / 2 - cx;
    const dy = SIZE / 2 - cy;
    Object.assign(p, {
        alive: true, wait: 0, x: cx, y: cy, px: cx, py: cy,
        dir: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 4) : (dy > 0 ? 3 : 1),
        queue: [], trail: [], area: size * size, ai: null
    });
    p.best = Math.max(p.best, p.area);
}

/**
 * players を渡すと席の中身を決められる（[{ isCPU, level }] を SEATS 人分）。省くと、席0が人で残りは CPU
 */
export function createGame({ seed = 1, level = 'normal', mode = 'survive', players = null } = {}) {
    const lv = normalizeLevel(level);
    const state = {
        version: 1,
        seed: seed >>> 0,
        rng: (seed ^ 0x51f0a3) >>> 0,
        level: lv,
        mode: normalizeMode(mode),
        frame: 0,
        phase: 'play',
        winner: -1,
        players: [],
        owner: new Array(CELLS).fill(0),
        trail: new Array(CELLS).fill(0),
        log: []
    };
    for (let seat = 0; seat < SEATS; seat++) {
        const given = players?.[seat];
        state.players.push(newPlayer(seat, normalizeLevel(given?.level ?? lv), given ? given.isCPU !== false : seat > 0));
    }
    const order = ANCHORS.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    state.players.forEach((p, seat) => {
        const [ax, ay] = ANCHORS[order[seat]];
        const x = ax + Math.floor(random(state) * 5) - 2;
        const y = ay + Math.floor(random(state) * 5) - 2;
        place(state, p, x, y, START_SIZE);
    });
    return state;
}

export function applyCommand(state, command) {
    if (state.phase !== 'play' || command?.type !== 'turn') return false;
    const p = state.players[command.seat];
    const dir = command.dir;
    if (!p?.alive || ![1, 2, 3, 4].includes(dir)) return false;
    // 覚えがいっぱいなら、後ろの1つを置き換える
    const keep = p.queue.length >= QUEUE_MAX ? p.queue.slice(0, QUEUE_MAX - 1) : p.queue;
    const last = keep.length ? keep[keep.length - 1] : p.dir;
    if (dir === last || dir === opposite(last)) return false;
    p.queue = [...keep, dir];
    state.log.push([state.frame, p.seat, dir]);
    return true;
}

const ahead = (p, dir) => [p.x + DIRS[dir][0], p.y + DIRS[dir][1]];
const fits = (p, dir) => inside(...ahead(p, dir));

// この1歩で進む向き。盤の外へ向くときは、端に沿って曲がる
function steer(state, p, wanted) {
    let dir = p.dir;
    if (wanted && wanted !== opposite(p.dir) && fits(p, wanted)) dir = wanted;
    if (fits(p, dir)) return dir;
    const sides = dir % 2 === 1 ? [p.x < SIZE / 2 ? 2 : 4, p.x < SIZE / 2 ? 4 : 2] : [p.y < SIZE / 2 ? 3 : 1, p.y < SIZE / 2 ? 1 : 3];
    const open = sides.filter(d => fits(p, d));
    const safe = open.find(d => state.trail[cellOf(...ahead(p, d))] !== p.seat + 1);
    return safe ?? open[0];
}

function takeQueued(p) {
    while (p.queue.length) {
        const dir = p.queue.shift();
        if (dir !== p.dir && dir !== opposite(p.dir) && fits(p, dir)) return dir;
    }
    return 0;
}

// やられた人の線と陣地を消す
function remove(state, seat) {
    const id = seat + 1;
    for (let c = 0; c < CELLS; c++) {
        if (state.trail[c] === id) state.trail[c] = 0;
        if (state.owner[c] === id) state.owner[c] = 0;
    }
    const p = state.players[seat];
    Object.assign(p, { alive: false, wait: RESPAWN, area: 0, trail: [], queue: [], ai: null });
}

const fill = new Uint8Array(CELLS);
const stack = new Int32Array(CELLS);

/**
 * 線を陣地につないだときに自分のものになるマス（線のマスと、盤の端から塗りつぶしで届かないマス）
 */
export function enclosed(state, seat) {
    const id = seat + 1;
    const { owner, trail } = state;
    fill.fill(0);
    let top = 0;
    const seed = (c) => {
        if (fill[c] || owner[c] === id || trail[c] === id) return;
        fill[c] = 1;
        stack[top++] = c;
    };
    for (let i = 0; i < SIZE; i++) {
        seed(i);
        seed(CELLS - SIZE + i);
        seed(i * SIZE);
        seed(i * SIZE + SIZE - 1);
    }
    while (top) {
        const c = stack[--top];
        const x = c % SIZE;
        if (x > 0) seed(c - 1);
        if (x < SIZE - 1) seed(c + 1);
        if (c >= SIZE) seed(c - SIZE);
        if (c < CELLS - SIZE) seed(c + SIZE);
    }
    const cells = [];
    for (let c = 0; c < CELLS; c++) if (!fill[c] && owner[c] !== id) cells.push(c);
    return cells;
}

function beat(state, emit) {
    const { owner, trail, players } = state;
    const moves = [];
    // 向きは、全員が動く前の盤で決める
    for (const p of players) {
        if (!p.alive) continue;
        const wanted = p.isCPU ? decide(state, p.seat) : takeQueued(p);
        const dir = steer(state, p, wanted);
        const [nx, ny] = ahead(p, dir);
        moves.push({ p, dir, nx, ny, from: cellOf(p.x, p.y), to: cellOf(nx, ny) });
    }

    // やられる人は、動く前の盤だけから決める（処理の順番で結果が変わらない）
    const deaths = new Map();                  // 席 → { reason, by }
    const cutters = new Map();                 // やられた席 → やった席の集まり
    const die = (seat, reason, by) => {
        if (!deaths.has(seat)) deaths.set(seat, { reason, by });
        if (by !== seat) {
            if (!cutters.has(seat)) cutters.set(seat, new Set());
            cutters.get(seat).add(by);
        }
    };
    for (const a of moves) {
        for (const b of moves) {
            if (a === b) continue;
            const same = a.to === b.to;
            const swap = a.to === b.from && b.to === a.from;
            // 自分の陣地にいる側は残る
            if ((same && owner[a.to] !== a.p.seat + 1) || (swap && owner[a.from] !== a.p.seat + 1)) die(a.p.seat, 'head', b.p.seat);
        }
    }
    for (const m of moves) {
        const hit = trail[m.to] - 1;
        if (hit >= 0 && hit === m.p.seat) die(hit, 'self', hit);
    }
    for (const m of moves) {
        const hit = trail[m.to] - 1;
        if (hit >= 0 && hit !== m.p.seat) die(hit, 'trail', m.p.seat);
    }
    for (const [seat, death] of deaths) {
        players[seat].death = death;
        for (const by of cutters.get(seat) ?? []) players[by].kills++;
        remove(state, seat);
        emit({ type: 'death', seat, reason: death.reason, by: death.by });
    }

    const survivors = moves.filter(m => !deaths.has(m.p.seat));
    for (const { p, dir, nx, ny, to } of survivors) {
        Object.assign(p, { px: p.x, py: p.y, x: nx, y: ny, dir });
        if (owner[to] !== p.seat + 1) {
            trail[to] = p.seat + 1;
            p.trail.push(to);
        }
    }

    // 陣地に戻った人の分を、まとめて塗る
    const captures = [];
    for (const { p, to } of survivors) {
        if (owner[to] === p.seat + 1 && p.trail.length) captures.push({ p, cells: enclosed(state, p.seat) });
    }
    const takenBy = new Map();                 // 陣地を取られた席 → 取った席
    if (captures.length) {
        // 重なったマスは、狭いほう（内側の囲み）が取る。処理の順番に左右されない
        const claim = new Map();
        for (const capture of captures) {
            for (const c of capture.cells) {
                const other = claim.get(c);
                if (other === undefined || capture.cells.length < other.cells.length) claim.set(c, capture);
                else if (capture.cells.length === other.cells.length && capture !== other) claim.set(c, { cells: capture.cells, p: null });
            }
        }
        const gained = new Map(captures.map(capture => [capture, []]));
        for (const [c, capture] of claim) {
            if (!capture.p) continue;
            const before = owner[c] - 1;
            if (before >= 0) takenBy.set(before, Math.min(takenBy.get(before) ?? SEATS, capture.p.seat));
            owner[c] = capture.p.seat + 1;
            if (trail[c] === capture.p.seat + 1) trail[c] = 0;
            gained.get(capture).push(c);
        }
        for (const [capture, cells] of gained) {
            for (const c of capture.p.trail) if (trail[c] === capture.p.seat + 1) trail[c] = 0;
            capture.p.trail = [];
            emit({ type: 'capture', seat: capture.p.seat, cells, gain: cells.length });
        }
    }

    if (captures.length || deaths.size) countAreas(state);

    // 陣地を全部奪われた人
    for (const p of players) {
        if (!p.alive || p.area > 0) continue;
        const by = takenBy.get(p.seat) ?? p.seat;
        p.death = { reason: 'taken', by };
        if (by !== p.seat) players[by].kills++;
        remove(state, p.seat);
        emit({ type: 'death', seat: p.seat, reason: 'taken', by });
    }

    // 立っている陣地を奪われた人は、その場から線が始まる
    for (const p of players) {
        if (!p.alive) continue;
        const c = cellOf(p.x, p.y);
        if (owner[c] !== p.seat + 1 && trail[c] === 0) {
            trail[c] = p.seat + 1;
            p.trail.push(c);
        }
    }

    for (const p of players) {
        if (!p.alive && p.wait === 0 && (p.isCPU || state.mode === 'timed') && spawn(state, p)) emit({ type: 'spawn', seat: p.seat });
    }
}

function countAreas(state) {
    const counts = new Array(SEATS + 1).fill(0);
    for (let c = 0; c < CELLS; c++) counts[state.owner[c]]++;
    for (const p of state.players) {
        p.area = counts[p.seat + 1];
        p.best = Math.max(p.best, p.area);
    }
}

// 空いた所（陣地も線もない正方形）から出直す。ほかの人の頭から離れた所を選ぶ。置けたら true
export function spawn(state, p) {
    const heads = state.players.filter(o => o.alive);
    const sum = new Int32Array((SIZE + 1) * (SIZE + 1));
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const c = cellOf(x, y);
            const used = state.owner[c] || state.trail[c] ? 1 : 0;
            sum[(y + 1) * (SIZE + 1) + x + 1] = used + sum[y * (SIZE + 1) + x + 1] + sum[(y + 1) * (SIZE + 1) + x] - sum[y * (SIZE + 1) + x];
        }
    }
    const used = (x0, y0, x1, y1) => sum[(y1 + 1) * (SIZE + 1) + x1 + 1] - sum[y0 * (SIZE + 1) + x1 + 1] - sum[(y1 + 1) * (SIZE + 1) + x0] + sum[y0 * (SIZE + 1) + x0];
    for (const [size, gap] of [[START_SIZE, 8], [3, 5]]) {
        const half = (size - 1) >> 1;
        const found = [];
        let far = gap;
        for (let cy = half + 1; cy < SIZE - half - 1; cy++) {
            for (let cx = half + 1; cx < SIZE - half - 1; cx++) {
                if (used(cx - half, cy - half, cx + half, cy + half)) continue;
                let near = 14;
                for (const o of heads) near = Math.min(near, Math.max(Math.abs(o.x - cx), Math.abs(o.y - cy)));
                if (near < far) continue;
                if (near > far) {
                    far = near;
                    found.length = 0;
                }
                found.push(cellOf(cx, cy));
            }
        }
        if (found.length) {
            const c = found[Math.floor(random(state) * found.length)];
            place(state, p, xOf(c), yOf(c), size);
            return true;
        }
    }
    p.wait = FPS / 2;
    return false;
}

function finish(state, winner, emit) {
    state.phase = 'over';
    state.winner = winner;
    emit({ type: 'over', winner });
}

// 広さがいちばんの席。並んだら -1（引き分け）
function leader(state) {
    const top = Math.max(...state.players.map(p => p.area));
    const first = state.players.filter(p => p.area === top);
    return first.length === 1 ? first[0].seat : -1;
}

export function step(state, emit = NOOP) {
    if (state.phase !== 'play') return;
    state.frame++;
    for (const p of state.players) if (!p.alive && p.wait > 0) p.wait--;
    if (state.frame % MOVE_TICKS === 0) {
        beat(state, emit);
        const full = state.players.find(p => p.area === CELLS);
        if (full) return finish(state, full.seat, emit);
        if (state.mode === 'survive' && !state.players[0].alive && !state.players[0].isCPU) return finish(state, leader(state), emit);
    }
    if (state.mode === 'timed' && state.frame >= TIME_LIMIT) finish(state, leader(state), emit);
}

export function advanceTo(state, frame, emit) {
    while (state.phase === 'play' && state.frame < frame) step(state, emit);
    return state;
}

// 始めの状態に記録の操作を当て直して、until の刻みまで進める
export function replay(start, log, until) {
    const state = createGame({
        seed: start.seed, level: start.level, mode: start.mode,
        players: start.players.map(p => ({ isCPU: p.isCPU, level: p.level }))
    });
    let i = 0;
    while (state.phase === 'play') {
        while (i < log.length && log[i][0] === state.frame) {
            const [, seat, dir] = log[i++];
            applyCommand(state, { type: 'turn', seat, dir });
        }
        if (state.frame >= until) break;
        step(state);
    }
    return state;
}

export function restore(data) {
    if (data?.version !== 1 || data.phase !== 'play' || !MODES.includes(data.mode)
        || !Array.isArray(data.players) || data.players.length !== SEATS || !Array.isArray(data.log)
        || data.owner?.length !== CELLS || data.trail?.length !== CELLS) return null;
    return data;
}

// 順位（自分より広い人の数 + 1）
export const rankOf = (state, seat) => 1 + state.players.filter(p => p.area > state.players[seat].area).length;

export const outcomeOf = (state) => ({
    won: state.winner === 0,
    draw: state.mode === 'timed' && state.winner === -1 && rankOf(state, 0) === 1,
    pct: percent(state.players[0].best),
    kills: state.players[0].kills,
    mode: state.mode
});

// やられた理由の文
export function reasonText(death) {
    if (!death) return '';
    const who = nameOf(death.by);
    switch (death.reason) {
        case 'self': return '自分の線を踏んだ';
        case 'trail': return `${who}に線を踏まれた`;
        case 'head': return `${who}と正面衝突した`;
        default: return `${who}に陣地を全部奪われた`;
    }
}
