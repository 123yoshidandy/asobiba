/**
 * CPU の手を決める（DOM に依存しない）
 * 使うのは公開された情報だけ（表の札・捨て札・自分が引いた札）。伏せた札と山札は見ず、残りの枚数から見込みを計算する
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からでたらめに選ぶ
 * - ふつう：小さい数を取り、いちばん大きい札と入れ替える
 * - つよい：置く・捨てる・引くの見込みを計算する。列のそろえ方、次の人に渡る札、開き切る時機も考える
 * - ヒント：つよいと同じ
 */

import { COUNTS, SLOTS, COLS, fullColumns, gridSum } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    hint: { kind: 'strong' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);

const pickOne = (list, random) => list[Math.floor(random() * list.length)];
const slotsOf = (grid, test) => Array.from({ length: SLOTS }, (_, i) => i).filter(i => grid[i] && test(grid[i]));

// まだ見えていない札の枚数（値ごと）と、その平均
function unseen(game, extra = null) {
    const left = { ...COUNTS };
    const see = (v) => { if (left[v] > 0) left[v]--; };
    game.players.forEach(p => p.grid.forEach(c => { if (c?.up) see(c.v); }));
    game.discard.forEach(see);
    if (extra !== null) see(extra);
    let count = 0;
    let sum = 0;
    for (const [v, n] of Object.entries(left)) {
        count += n;
        sum += v * n;
    }
    return { left, count, mean: count ? sum / count : 5 };
}

// 札を置いたあとの並び（そろった列は消す）
function placed(grid, slot, v) {
    const next = [...grid];
    next[slot] = { v, up: true };
    for (const col of fullColumns(next)) for (let row = 0; row < 3; row++) next[col + COLS * row] = null;
    return next;
}

// 並びの見込みの点（小さいほどよい）。同じ数が2枚ある列は、そろう見込みの分を引く
function estimate(grid, mean) {
    let total = 0;
    for (let col = 0; col < COLS; col++) {
        const cards = [grid[col], grid[col + COLS], grid[col + COLS * 2]];
        if (!cards[0] && !cards[1] && !cards[2]) continue;
        const up = cards.filter(c => c?.up).map(c => c.v);
        for (const c of cards) total += c ? (c.up ? c.v : mean) : 0;
        if (up.length === 2 && up[0] === up[1] && up[0] > 0) total -= up[0] * 0.9;
    }
    return total;
}

// 捨てた札 v が、次の人の得になる大きさ
function gift(game, seat, v, mean) {
    const next = game.players[(seat + 1) % game.players.length];
    const base = estimate(next.grid, mean);
    let best = 0;
    for (const slot of slotsOf(next.grid, () => true)) best = Math.max(best, base - estimate(placed(next.grid, slot, v), mean));
    return best;
}

// 置いて開き切るときの損得（自分が少なくなければ点が2倍になる）
function closing(game, seat, grid, mean) {
    if (game.ender !== null || !grid.every(c => !c || c.up)) return 0;
    const mine = gridSum(grid);
    const others = game.players.filter(p => p.id !== seat).map(p => estimate(p.grid, mean) - 4);
    const low = Math.min(...others);
    return mine < low ? -6 : Math.max(0, mine);
}

// v を置くのにいちばんよい場所と、その損得（小さいほどよい）
function bestPlace(game, seat, v, mean) {
    const grid = game.players[seat].grid;
    const base = estimate(grid, mean);
    let best = null;
    for (const slot of slotsOf(grid, () => true)) {
        const card = grid[slot];
        const next = placed(grid, slot, v);
        let score = estimate(next, mean) - base + closing(game, seat, next, mean);
        // 外す札が次の人に渡る。伏せた札は中身が分からないので、平均的な渡り方を足す
        score += card.up ? gift(game, seat, card.v, mean) * 0.25 : 0.6;
        if (!best || score < best.score) best = { slot, score };
    }
    return best;
}

// 引いた札を捨てて開く手の、場所と損得
function bestDrop(game, seat, v, mean) {
    const grid = game.players[seat].grid;
    const down = slotsOf(grid, c => !c.up);
    if (!down.length) return null;
    // そろう見込みのある列（同じ数が2枚）を先に開く
    const value = (slot) => {
        const col = slot % COLS;
        const up = [0, 1, 2].map(r => grid[col + COLS * r]).filter(c => c?.up).map(c => c.v);
        return up.length === 2 && up[0] === up[1] ? 2 : up.length;
    };
    const slot = down.reduce((a, b) => (value(b) > value(a) ? b : a));
    let score = -0.4 + gift(game, seat, v, mean) * 0.25;
    if (down.length === 1 && game.ender === null) {
        const next = grid.map((c, i) => (i === slot ? { v: mean, up: true } : c));
        score += closing(game, seat, next, mean);
    }
    return { slot, score };
}

function decideStrong(game, seat) {
    if (game.phase === 'drawn') {
        const { mean } = unseen(game, game.drawn);
        const place = bestPlace(game, seat, game.drawn, mean);
        const drop = bestDrop(game, seat, game.drawn, mean);
        return drop && drop.score < place.score ? { type: 'drop', slot: drop.slot } : { type: 'place', slot: place.slot };
    }
    const info = unseen(game);
    const take = bestPlace(game, seat, game.discard.at(-1), info.mean);
    let draw = 0;
    for (const [value, n] of Object.entries(info.left)) {
        if (!n) continue;
        const v = Number(value);
        const place = bestPlace(game, seat, v, info.mean).score;
        const drop = bestDrop(game, seat, v, info.mean)?.score ?? Infinity;
        draw += Math.min(place, drop) * n / info.count;
    }
    return take.score <= draw ? { type: 'take', slot: take.slot } : { type: 'draw' };
}

// ふつうの置き場所：列がそろう場所 → いちばん大きい表の札 → 伏せた札
function normalSlot(game, seat, v, random) {
    const grid = game.players[seat].grid;
    const clears = slotsOf(grid, () => true).find(slot => v >= 0 && placed(grid, slot, v)[slot] === null);
    if (clears !== undefined) return clears;
    const up = slotsOf(grid, c => c.up && c.v > v);
    const down = slotsOf(grid, c => !c.up);
    const high = up.length ? up.reduce((a, b) => (grid[b].v > grid[a].v ? b : a)) : null;
    if (high !== null && (grid[high].v - v >= 4 || !down.length)) return high;
    if (v <= 4 && down.length) return pickOne(down, random);
    return high;
}

function decideNormal(game, seat, random) {
    const grid = game.players[seat].grid;
    const down = slotsOf(grid, c => !c.up);
    if (game.phase === 'drawn') {
        const slot = game.drawn <= 6 ? normalSlot(game, seat, game.drawn, random) : null;
        if (slot !== null) return { type: 'place', slot };
        if (down.length) return { type: 'drop', slot: pickOne(down, random) };
        return { type: 'place', slot: slotsOf(grid, () => true).reduce((a, b) => (grid[b].v > grid[a].v ? b : a)) };
    }
    const top = game.discard.at(-1);
    const slot = top <= 3 ? normalSlot(game, seat, top, random) : null;
    return slot === null ? { type: 'draw' } : { type: 'take', slot };
}

function decideEasy(game, seat, random) {
    const grid = game.players[seat].grid;
    const any = () => pickOne(slotsOf(grid, () => true), random);
    if (game.phase === 'drawn') {
        const down = slotsOf(grid, c => !c.up);
        return down.length && random() < 0.5 ? { type: 'drop', slot: pickOne(down, random) } : { type: 'place', slot: any() };
    }
    return random() < 0.3 ? { type: 'take', slot: any() } : { type: 'draw' };
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.phase === 'roundEnd') return { type: 'next' };
    const random = cpuRandom(game, seat);
    if (game.phase === 'open') return { type: 'open', slot: pickOne(slotsOf(game.players[seat].grid, c => !c.up), random) };
    if (profile.kind === 'strong') return decideStrong(game, seat);
    if (profile.kind === 'normal') return decideNormal(game, seat, random);
    return decideEasy(game, seat, random);
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = choose(game, seat, profile);
    return command ? game.applyCommand(seat, command) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
