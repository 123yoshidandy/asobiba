/**
 * 玉を撃つパズルのルール（DOM に触れない）
 *
 * 盤は、横に 11 個（1段おきに 10 個）の蜂の巣の形。天井（row 0）につながった玉だけが残る
 * 操作は applyCommand に通す：{ type: 'shoot', a }（a は向きの横の成分 ×10000 の整数。負が左）と { type: 'swap' }
 * 乱数は、局面に持つ状態（rng）だけを使う。同じ面・シードと同じ操作なら、同じ結果になる
 */

import { nextRandom } from './random.js';
import { buildLevel, levelParams } from './levels.js';

export const W = 352;
export const H = 540;
export const R = 16;
export const D = R * 2;
export const ROW = R * Math.sqrt(3);
export const COLS = 11;
export const SHOOTER = Object.freeze({ x: W / 2, y: 492 });
export const DEAD_Y = 450;          // 玉の下の端がこの線を超えると負け
export const MAX_A = 9850;          // 水平に近すぎる向きは撃てない
export const COLOR_COUNT = 6;
export const COLOR_NAMES = ['赤', '青', '緑', '黄', '紫', '水色'];
export const POP_POINT = 10;
export const DROP_POINT = 20;
export const CLEAR_BONUS = 500;
const HIT = R * 1.7;                // 玉の中心がここまで近づくと、当たり
const STEP = 2;

export const isShifted = (state, r) => ((r + state.parity) & 1) === 1;
export const rowWidth = (state, r) => (isShifted(state, r) ? COLS - 1 : COLS);
export const ceilingY = (state) => state.drop * ROW;

export function cellXY(state, r, c) {
    return { x: R + c * D + (isShifted(state, r) ? R : 0), y: R + (r + state.drop) * ROW };
}

export const colorAt = (state, r, c) => (state.rows[r]?.[c] ?? -1);

export function neighbors(state, r, c) {
    const shift = isShifted(state, r) ? 1 : 0;
    const list = [[r, c - 1], [r, c + 1]];
    for (const nr of [r - 1, r + 1]) list.push([nr, c - 1 + shift], [nr, c + shift]);
    return list.filter(([nr, nc]) => nr >= 0 && nc >= 0 && nc < rowWidth(state, nr));
}

export function presentColors(state) {
    const seen = new Set();
    for (const row of state.rows) for (const color of row) if (color >= 0) seen.add(color);
    return [...seen].sort((a, b) => a - b);
}

export const bubbleCount = (state) => state.rows.reduce((n, row) => n + row.filter(c => c >= 0).length, 0);

function draw(state) {
    const next = nextRandom(state.rng);
    state.rng = next.state;
    return next.value;
}

// 盤にある色から選ぶ（役に立たない色は出さない）
function pickColor(state) {
    const colors = presentColors(state);
    return colors.length ? colors[Math.floor(draw(state) * colors.length)] : 0;
}

const widthFor = (parity, r) => (((r + parity) & 1) === 1 ? COLS - 1 : COLS);

export function createGame({ mode = 'level', level = 1, seed = 1 } = {}) {
    const state = {
        mode: mode === 'endless' ? 'endless' : 'level',
        level, seed: seed >>> 0,
        rows: [], parity: 0, drop: 0,
        shots: 0, sinceDrop: 0, every: 6, added: 0,
        queue: [0, 0], rng: 0, score: 0,
        over: null, log: []
    };
    if (state.mode === 'level') {
        const built = buildLevel(level);
        state.rows = built.rows;
        state.every = levelParams(level).every;
        state.seed = built.seed;
        state.rng = built.seed;
    } else {
        state.rng = state.seed;
        for (let r = 0; r < 5; r++) state.rows.push(randomRow(state, widthFor(0, r), 4));
    }
    state.queue = [pickColor(state), pickColor(state)];
    return state;
}

// 終わりなしの遊び方で足す段。横に同じ色が並びやすくする
function randomRow(state, width, colors) {
    const row = [];
    for (let c = 0; c < width; c++) {
        const same = c > 0 && draw(state) < 0.4;
        row.push(same ? row[c - 1] : Math.floor(draw(state) * colors));
    }
    return row;
}

export const endlessColors = (added) => (added < 8 ? 4 : added < 24 ? 5 : 6);
export const endlessEvery = (added) => (added < 6 ? 6 : added < 18 ? 5 : 4);

function addRow(state) {
    state.parity ^= 1;
    state.rows.unshift(randomRow(state, widthFor(state.parity, 0), endlessColors(state.added)));
    state.added++;
}

export const aimVector = (a) => {
    const dx = Math.max(-MAX_A, Math.min(MAX_A, a)) / 10000;
    return { dx, dy: -Math.sqrt(1 - dx * dx) };
};

// 指の位置（盤の座標）から向き a を作る。撃てる向きでなければ null。発射台より下へ引いたときは、逆の向きに撃つ
export function aimFrom(px, py) {
    let dx = px - SHOOTER.x;
    let dy = py - SHOOTER.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 26 || Math.abs(dy) < 8) return null;
    if (dy > 0) { dx = -dx; dy = -dy; }
    return Math.max(-MAX_A, Math.min(MAX_A, Math.round(dx / len * 10000)));
}

// (x, y) にある玉が、ほかの玉に当たったか
function touches(state, x, y) {
    const mid = Math.round((y - R) / ROW) - state.drop;
    for (let r = Math.max(0, mid - 1); r <= mid + 1; r++) {
        const row = state.rows[r];
        if (!row) continue;
        const offset = R + (isShifted(state, r) ? R : 0);
        const c0 = Math.round((x - offset) / D);
        const cy = R + (r + state.drop) * ROW;
        for (let c = c0 - 1; c <= c0 + 1; c++) {
            if (!(row[c] >= 0)) continue;
            const ex = x - (offset + c * D);
            const ey = y - cy;
            if (ex * ex + ey * ey < HIT * HIT) return true;
        }
    }
    return false;
}

// 当たった場所の近くの空きのマスで、天井かほかの玉に接するもの
function snap(state, x, y) {
    let best = null;
    const mid = Math.max(0, Math.round((y - R) / ROW) - state.drop);
    for (let span = 1; !best && span < 20; span++) {
        for (let r = Math.max(0, mid - span); r <= mid + span; r++) {
            for (let c = 0; c < rowWidth(state, r); c++) {
                if (colorAt(state, r, c) >= 0) continue;
                if (r > 0 && !neighbors(state, r, c).some(([nr, nc]) => colorAt(state, nr, nc) >= 0)) continue;
                const p = cellXY(state, r, c);
                const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
                if (!best || d < best.d) best = { r, c, d };
            }
        }
    }
    return best && { r: best.r, c: best.c };
}

/**
 * 玉の飛ぶ道筋。壁で跳ね返り、天井か玉に当たったら止まる。狙いの道筋と、撃った結果は、この同じ計算を使う
 * 返り値：{ points: [発射台, 跳ね返った点…, 止まった点], cell: { r, c } }
 */
export function trace(state, a) {
    let { dx, dy } = aimVector(a);
    let x = SHOOTER.x;
    let y = SHOOTER.y;
    const points = [{ x, y }];
    const top = ceilingY(state) + R;
    for (let i = 0; i < 4000; i++) {
        x += dx * STEP;
        y += dy * STEP;
        if (x < R) { x = 2 * R - x; dx = -dx; points.push({ x: R, y }); }
        else if (x > W - R) { x = 2 * (W - R) - x; dx = -dx; points.push({ x: W - R, y }); }
        if (y <= top) { y = top; break; }
        if (touches(state, x, y)) break;
    }
    points.push({ x, y });
    return { points, cell: snap(state, x, y) };
}

// 同じ色でつながるひとかたまり
export function groupAt(state, r, c) {
    const color = colorAt(state, r, c);
    if (color < 0) return [];
    const seen = new Set([`${r},${c}`]);
    const list = [[r, c]];
    for (let i = 0; i < list.length; i++) {
        for (const [nr, nc] of neighbors(state, list[i][0], list[i][1])) {
            const key = `${nr},${nc}`;
            if (seen.has(key) || colorAt(state, nr, nc) !== color) continue;
            seen.add(key);
            list.push([nr, nc]);
        }
    }
    return list;
}

// 天井につながっていない玉
export function floating(state) {
    const seen = new Set();
    const list = [];
    (state.rows[0] ?? []).forEach((color, c) => {
        if (color >= 0) { seen.add(`0,${c}`); list.push([0, c]); }
    });
    for (let i = 0; i < list.length; i++) {
        for (const [nr, nc] of neighbors(state, list[i][0], list[i][1])) {
            const key = `${nr},${nc}`;
            if (seen.has(key) || colorAt(state, nr, nc) < 0) continue;
            seen.add(key);
            list.push([nr, nc]);
        }
    }
    const loose = [];
    state.rows.forEach((row, r) => row.forEach((color, c) => {
        if (color >= 0 && !seen.has(`${r},${c}`)) loose.push([r, c]);
    }));
    return loose;
}

const remove = (state, cells) => cells.map(([r, c]) => {
    const item = { r, c, color: state.rows[r][c], ...cellXY(state, r, c) };
    state.rows[r][c] = -1;
    return item;
});

// 空になった下の段を消す
function trim(state) {
    while (state.rows.length && state.rows[state.rows.length - 1].every(c => !(c >= 0))) state.rows.pop();
}

export const lowestY = (state) => {
    for (let r = state.rows.length - 1; r >= 0; r--) {
        if (state.rows[r].some(c => c >= 0)) return cellXY(state, r, 0).y + R;
    }
    return 0;
};

function place(state, cell, color) {
    while (state.rows.length <= cell.r) state.rows.push(Array(widthFor(state.parity, state.rows.length)).fill(-1));
    state.rows[cell.r][cell.c] = color;
}

function shoot(state, a) {
    const color = state.queue[0];
    const path = trace(state, a);
    place(state, path.cell, color);
    const group = groupAt(state, path.cell.r, path.cell.c);
    let popped = [];
    let dropped = [];
    if (group.length >= 3) {
        popped = remove(state, group);
        dropped = remove(state, floating(state));
        state.score += popped.length * POP_POINT + dropped.length * DROP_POINT;
    }
    trim(state);
    state.shots++;
    state.sinceDrop++;
    const event = { type: 'shoot', color, points: path.points, cell: path.cell, popped, dropped, lowered: false, cleared: false };
    if (!bubbleCount(state)) {
        state.score += CLEAR_BONUS;
        if (state.mode === 'level') {
            state.over = 'win';
            return event;
        }
        event.cleared = true;
        state.rows = [];
        state.sinceDrop = 0;
        for (let i = 0; i < 4; i++) addRow(state);
        state.queue = [pickColor(state), pickColor(state)];
        return event;
    }
    if (state.sinceDrop >= state.every) {
        state.sinceDrop = 0;
        event.lowered = true;
        if (state.mode === 'level') state.drop++;
        else {
            addRow(state);
            state.every = endlessEvery(state.added);
        }
    }
    if (lowestY(state) > DEAD_Y) state.over = 'lose';
    const colors = presentColors(state);
    state.queue[0] = colors.includes(state.queue[1]) ? state.queue[1] : pickColor(state);
    state.queue[1] = pickColor(state);
    return event;
}

// 操作を1つ当てる。当てられない操作は null（局面も記録も変わらない）
export function applyCommand(state, command) {
    if (state.over || !command) return null;
    if (command.type === 'swap') {
        if (state.queue[0] === state.queue[1]) return null;
        state.queue = [state.queue[1], state.queue[0]];
        state.log.push({ type: 'swap' });
        return { type: 'swap' };
    }
    if (command.type === 'shoot' && Number.isInteger(command.a) && Math.abs(command.a) <= MAX_A) {
        const event = shoot(state, command.a);
        state.log.push({ type: 'shoot', a: command.a });
        return event;
    }
    return null;
}

// 記録（始めの設定と操作）から、同じ局面を作り直す。当てられない操作があれば投げる
export function replay({ mode, level, seed, log }) {
    const state = createGame({ mode, level, seed });
    for (const command of log) if (!applyCommand(state, command)) throw new Error('当てられない操作があります');
    return state;
}

export const persist = (state) => ({ mode: state.mode, level: state.level, seed: state.seed, log: state.log });
