/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(30)（0 なし／1 白／2 黒）、手持ちは Int8Array(3)（添字は色）。置く・動かす・取るを1つの「手」にまとめて読む
 *   手の符号：((from * 30 + to) * 31 + rem)。from 30 は手持ちから置く、rem 30 は取らない
 * - アルファベータ法（ネガマックス）。駒を取る手から試す
 * - 点は、駒の数の差が中心。1手で取れる手の数・並びの芽（3マスの窓に自分が2つで空きが1つ）・動かせる手の数（多いほどよい）を足す
 * - 深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 */

import { COLS, ROWS, CELLS, NEIGHBORS, runsThrough } from './rules.js';

export const WIN = 100000;
const NONE = CELLS;
const MOVE_BASE = CELLS + 1;

const decode = (code) => {
    const rem = code % MOVE_BASE;
    const t = (code - rem) / MOVE_BASE;
    const to = t % CELLS;
    return { from: (t - to) / CELLS, to, rem };
};

const countOf = (b, color) => {
    let n = 0;
    for (let pt = 0; pt < CELLS; pt++) if (b[pt] === color) n++;
    return n;
};

// to で、ちょうど3つの並びができるか（from は動かす駒の元のマス。置くときは -1）
const threeAt = (b, to, color, from) => {
    const r = runsThrough(b, to, color, from < 0 ? null : from);
    return Math.floor(r / 10) === 3 || r % 10 === 3;
};
// 置くとき、4つ以上の並びができるか
const bigAt = (b, to, color) => {
    const r = runsThrough(b, to, color, null);
    return r >= 40 || r % 10 >= 4;
};

// 取れる駒（相手の駒のすべて）
export function removables(b, victim) {
    const all = [];
    for (let pt = 0; pt < CELLS; pt++) if (b[pt] === victim) all.push(pt);
    return all;
}

// color の手を out に書き、数を返す（駒を取る手が先頭に並ぶ）
export function generate(b, h, color, out) {
    const victim = 3 - color;
    let n = 0;
    let rems = null;
    let head = 0; // out[0..head) が駒を取る手
    if (h[color] > 0) {
        // 置く：4つ以上の並びができる点は除く（すべてそうなら、空きのすべて）
        const start = n;
        for (let pt = 0; pt < CELLS; pt++) if (b[pt] === 0 && !bigAt(b, pt, color)) out[n++] = (NONE * CELLS + pt) * MOVE_BASE + NONE;
        if (n === start) for (let pt = 0; pt < CELLS; pt++) if (b[pt] === 0) out[n++] = (NONE * CELLS + pt) * MOVE_BASE + NONE;
        return n;
    }
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color) continue;
        const around = NEIGHBORS[from];
        for (let k = 0; k < around.length; k++) {
            const to = around[k];
            if (b[to] !== 0) continue;
            if (threeAt(b, to, color, from)) {
                rems ??= removables(b, victim);
                for (const rem of rems) {
                    out[n++] = out[head];
                    out[head++] = (from * CELLS + to) * MOVE_BASE + rem;
                }
            } else {
                out[n++] = (from * CELLS + to) * MOVE_BASE + NONE;
            }
        }
    }
    return n;
}

export function apply(b, h, color, code) {
    const { from, to, rem } = decode(code);
    if (from === NONE) h[color]--;
    else b[from] = 0;
    b[to] = color;
    if (rem !== NONE) b[rem] = 0;
}

export function undo(b, h, color, code) {
    const { from, to, rem } = decode(code);
    if (rem !== NONE) b[rem] = 3 - color;
    b[to] = 0;
    if (from === NONE) h[color]++;
    else b[from] = color;
}

// 3マスの窓（横と縦）。窓の中に color が2つで空きが1つ：並びの芽
const WINDOWS = [];
for (let y = 0; y < ROWS; y++) for (let x = 0; x + 2 < COLS; x++) WINDOWS.push([y * COLS + x, y * COLS + x + 1, y * COLS + x + 2]);
for (let x = 0; x < COLS; x++) for (let y = 0; y + 2 < ROWS; y++) WINDOWS.push([y * COLS + x, (y + 1) * COLS + x, (y + 2) * COLS + x]);

// color が動かして取れる手の数と、動かせる手の数
function moveStats(b, color) {
    let capture = 0;
    let moves = 0;
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color) continue;
        const around = NEIGHBORS[from];
        for (let k = 0; k < around.length; k++) {
            const to = around[k];
            if (b[to] !== 0) continue;
            moves++;
            if (threeAt(b, to, color, from)) capture++;
        }
    }
    return [capture, moves];
}

// 手番 me から見た局面の点
export function evaluate(b, h, me, ply = 0) {
    const foe = 3 - me;
    const placing = h[me] > 0 || h[foe] > 0;
    let seeds = 0;   // 並びの芽（自分 - 相手）
    let threes = 0;  // いま3つ並んでいる窓（自分 - 相手。崩して作り直せるので、置く間は少し価値がある）
    for (let k = 0; k < WINDOWS.length; k++) {
        const w = WINDOWS[k];
        let mine = 0;
        let theirs = 0;
        for (let i = 0; i < 3; i++) {
            const s = b[w[i]];
            if (s === me) mine++;
            else if (s === foe) theirs++;
        }
        if (mine === 2 && theirs === 0) seeds++;
        else if (theirs === 2 && mine === 0) seeds--;
        else if (mine === 3) threes++;
        else if (theirs === 3) threes--;
    }
    const total = (c) => countOf(b, c) + h[c];
    let score = 100 * (total(me) - total(foe));
    if (placing) {
        score += 7 * seeds + 5 * threes;
        // 盤の中ほどのほうが、あとで動かしやすい
        for (let pt = 0; pt < CELLS; pt++) {
            const s = b[pt];
            if (s) score += (s === me ? 1 : -1) * NEIGHBORS[pt].length;
        }
        return score;
    }
    const [capMe, movesMe] = moveStats(b, me);
    const [capFoe, movesFoe] = moveStats(b, foe);
    if (movesMe === 0) return -WIN + ply; // 動かせる駒がない（負け）
    if (movesFoe === 0) score += 400;      // 相手が動かせない（動かしたあとの相手の番で負けにできる）
    // 次に取れる手があるなら、駒1つぶんに近い価値。相手の取れる手は、自分の番のあとなので少し控えめ
    score += (capMe > 0 ? 70 + 10 * Math.min(capMe, 3) : 0) - (capFoe > 0 ? 45 + 5 * Math.min(capFoe, 3) : 0);
    score += 2 * (movesMe - movesFoe) + 5 * seeds + 3 * threes;
    return score;
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(limit) {
        this.nodes = 0;
        this.limit = limit;
        this.b = new Int8Array(CELLS);
        this.h = new Int8Array(3);
        this.buf = Array.from({ length: 40 }, () => new Int32Array(2048));
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // color の番の局面を depth 手読む（終わっていない局面）
    nega(depth, color, alpha, beta, ply) {
        this.tick();
        const { b, h } = this;
        if (depth === 0) return evaluate(b, h, color, ply);
        const out = this.buf[ply];
        const n = generate(b, h, color, out);
        if (n === 0) return -WIN + ply; // 動かせる手がない（負け）
        const foe = 3 - color;
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const code = out[i];
            apply(b, h, color, code);
            const v = (countOf(b, foe) + h[foe] <= 2) ? WIN - ply : -this.nega(depth - 1, foe, -beta, -alpha, ply + 1);
            undo(b, h, color, code);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }
}

/**
 * 根の手それぞれの点
 * position：{ board（長さ30。0 なし・1 白・2 黒）, hand（[白の手持ち, 黒の手持ち]）, color（手番の色）, pending（3つの並びができて、取る駒を選ぶ途中か）}
 * opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit }
 * 戻り値：{ scored: [{ code, score }], depth, nodes }（pending のときの code は、取るマスそのもの）
 */
export function analyze(position, opt) {
    const s = new Searcher(Infinity);
    const { b, h } = s;
    position.board.forEach((v, i) => { b[i] = v; });
    h[1] = position.hand[0];
    h[2] = position.hand[1];
    const color = position.color;
    const foe = 3 - color;
    const roots = [];
    if (position.pending) {
        removables(b, foe).forEach(pt => roots.push(pt));
    } else {
        const out = s.buf[0];
        const n = generate(b, h, color, out);
        for (let i = 0; i < n; i++) roots.push(out[i]);
    }
    if (!roots.length) return { scored: [], depth: 0, nodes: 0 };

    // 手を打ったあとの点（相手の番から見た点を反転する）
    const after = (code, depth) => {
        if (position.pending) b[code] = 0;
        else apply(b, h, color, code);
        const v = (countOf(b, foe) + h[foe] <= 2) ? WIN : -s.nega(depth - 1, foe, -Infinity, Infinity, 1);
        if (position.pending) b[code] = foe;
        else undo(b, h, color, code);
        return v;
    };

    let scored = roots.map(code => ({ code, score: 0 }));
    let reached = 0;
    for (let d = 1; d <= (opt.maxDepth ?? opt.depth); d++) {
        s.limit = d > opt.depth ? (opt.nodeLimit ?? Infinity) : Infinity;
        s.nodes = d > opt.depth ? s.nodes : 0;
        const order = [...scored].sort((x, y) => y.score - x.score);
        try {
            // 根は、すべての手を同じ窓で読む（雑音を足して選ぶので、同点の差も要る）
            scored = order.map(({ code }) => ({ code, score: after(code, d) }));
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            // 途中の読みは捨てる（盤は読む前の形に戻して、前の深さの答えを使う）
            position.board.forEach((v, i) => { b[i] = v; });
            h[1] = position.hand[0];
            h[2] = position.hand[1];
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored, depth: reached, nodes: s.nodes };
}

export { decode, countOf, threeAt, bigAt };
