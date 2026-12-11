/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(30)（0 なし／1 白／2 黒）、手持ちは Int8Array(3)（添字は色）。置く・歩く・跳ぶ（と、ボーナスで取る駒）を1つの「手」にまとめて読む
 *   手の符号：((from * 30 + to) * 32 + rem)。from 30 は手持ちから置く、rem 30 は取らない、rem 31 は相手の手持ちから取る
 *   跳ぶ手は、from と to が縦か横に2マス離れ、間のマスが跳び越される駒
 * - アルファベータ法（ネガマックス）。跳ぶ手から試す
 * - 点は、駒の数（盤の上と手持ちの合計）の差が中心。次に跳べる手があるか を足す。つよいは、動かせる手の数・封じ込め・弱い駒（両隣が空き）も見る
 * - 深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 */

import { COLS, ROWS, CELLS, NEIGHBORS, JUMPS, positionHash } from './rules.js';

export const WIN = 100000;
export const DRAW_CONTEMPT = 40; // 引き分けは、駒0.4個ぶんの損とみなす（勝ちを目指す強さが、引き分けに逃げないように）
const NONE = CELLS;          // from：手持ちから置く／rem：取らない
const HAND = CELLS + 1;      // rem：相手の手持ちから取る
const MOVE_BASE = CELLS + 2;

const decode = (code) => {
    const rem = code % MOVE_BASE;
    const t = (code - rem) / MOVE_BASE;
    const to = t % CELLS;
    return { from: (t - to) / CELLS, to, rem };
};
const encode = (from, to, rem) => (from * CELLS + to) * MOVE_BASE + rem;
// 跳び越すマス（from と to が2マス離れているとき）。歩く・置くなら -1
const overOf = (from, to) => (from < CELLS && Math.abs(from - to) !== 1 && Math.abs(from - to) !== 6 ? (from + to) / 2 : -1);

const countOf = (b, color) => {
    let n = 0;
    for (let pt = 0; pt < CELLS; pt++) if (b[pt] === color) n++;
    return n;
};

// 色 color の盤の上の駒のマスを out に書く
const piecesOn = (b, color, out) => {
    let n = 0;
    for (let pt = 0; pt < CELLS; pt++) if (b[pt] === color) out[n++] = pt;
    return n;
};

// color の手を out に書き、数を返す（跳ぶ手が先頭に並ぶ）
export function generate(b, h, color, out) {
    const foe = 3 - color;
    let n = 0;
    let head = 0; // out[0..head) が跳ぶ手
    const rems = [];
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color) continue;
        const jumps = JUMPS[from];
        for (let k = 0; k < jumps.length; k++) {
            const over = jumps[k][0];
            const to = jumps[k][1];
            if (b[over] !== foe || b[to] !== 0) continue;
            // ボーナスで取る駒：跳び越した駒以外の、盤の上の相手の駒。なければ手持ちから。どちらもなければ取らない
            rems.length = 0;
            for (let pt = 0; pt < CELLS; pt++) if (b[pt] === foe && pt !== over) rems.push(pt);
            if (!rems.length) rems.push(h[foe] > 0 ? HAND : NONE);
            for (let r = 0; r < rems.length; r++) {
                out[n++] = out[head];
                out[head++] = encode(from, to, rems[r]);
            }
        }
    }
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color) continue;
        const around = NEIGHBORS[from];
        for (let k = 0; k < around.length; k++) if (b[around[k]] === 0) out[n++] = encode(from, around[k], NONE);
    }
    if (h[color] > 0) for (let pt = 0; pt < CELLS; pt++) if (b[pt] === 0) out[n++] = encode(NONE, pt, NONE);
    return n;
}

export function apply(b, h, color, code) {
    const { from, to, rem } = decode(code);
    if (from === NONE) h[color]--;
    else {
        b[from] = 0;
        const over = overOf(from, to);
        if (over >= 0) b[over] = 0;
    }
    b[to] = color;
    if (rem === HAND) h[3 - color]--;
    else if (rem !== NONE) b[rem] = 0;
}

export function undo(b, h, color, code) {
    const { from, to, rem } = decode(code);
    if (rem === HAND) h[3 - color]++;
    else if (rem !== NONE) b[rem] = 3 - color;
    b[to] = 0;
    if (from === NONE) h[color]++;
    else {
        b[from] = color;
        const over = overOf(from, to);
        if (over >= 0) b[over] = 3 - color;
    }
}

// color の、動かせる手の数と、跳べる手の数（歩く・跳ぶ）
function moveStats(b, color) {
    const foe = 3 - color;
    let jumps = 0;
    let moves = 0;
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color) continue;
        const around = NEIGHBORS[from];
        for (let k = 0; k < around.length; k++) if (b[around[k]] === 0) moves++;
        const js = JUMPS[from];
        for (let k = 0; k < js.length; k++) {
            if (b[js[k][0]] === foe && b[js[k][1]] === 0) {
                jumps++;
                moves++;
            }
        }
    }
    return [jumps, moves];
}

// 「弱い駒」：向かい合う両隣（左右か上下）がどちらも盤の上の空きマス。そこへ相手が来れば、跳び越される形になる
function weakCount(b, color) {
    let n = 0;
    for (let pt = 0; pt < CELLS; pt++) {
        if (b[pt] !== color) continue;
        const x = pt % COLS;
        const y = (pt - x) / COLS;
        if ((x > 0 && x < COLS - 1 && b[pt - 1] === 0 && b[pt + 1] === 0) || (y > 0 && y < ROWS - 1 && b[pt - COLS] === 0 && b[pt + COLS] === 0)) n++;
    }
    return n;
}

// 手番 me から見た局面の点
// rich：動ける手の数・封じ込め・弱い駒も見る（つよい）。そうでなければ、駒の数と跳べる手だけ
export function evaluate(b, h, me, ply = 0, rich = true) {
    const foe = 3 - me;
    const total = (c) => countOf(b, c) + h[c];
    let score = 100 * (total(me) - total(foe));
    const [jumpMe, movesMe] = moveStats(b, me);
    const [jumpFoe, movesFoe] = moveStats(b, foe);
    if (movesMe === 0 && h[me] === 0) return -WIN + ply; // 置くことも動かすこともできない（負け）
    // 跳べば、駒2つぶんの得。自分の番なので、自分の跳べる手は大きく、相手の跳べる手は（かわせるので）少し控えめに
    score += (jumpMe > 0 ? 130 + 10 * Math.min(jumpMe, 3) : 0) - (jumpFoe > 0 ? 60 + 5 * Math.min(jumpFoe, 3) : 0);
    if (!rich) return score + 2 * (movesMe - movesFoe);
    // 駒が減るほど、1つの差が大きくなる（リードしているときは交換を、負けているときは交換を避ける）
    score += (total(me) - total(foe)) * Math.max(0, 24 - total(me) - total(foe)) * 5;
    score += 4 * (movesMe - movesFoe);
    // 手持ちのない相手の動ける手が少ないほど、封じ込めて勝てる（置くことも動かすこともできなければ勝ち）。逆も同じ
    if (h[foe] === 0 && movesFoe < 5) score += 30 * (5 - movesFoe);
    if (h[me] === 0 && movesMe < 5) score -= 30 * (5 - movesMe);
    score += 4 * (weakCount(b, foe) - weakCount(b, me));
    // 盤の中ほど・隅：端と隅の駒は、跳び越されにくい（越える駒の外側に空きが要る）。手持ちの駒は守られている
    let safe = 0;
    for (let pt = 0; pt < CELLS; pt++) {
        const s = b[pt];
        if (!s) continue;
        safe += (s === me ? 1 : -1) * (4 - NEIGHBORS[pt].length);
    }
    score += 3 * safe;
    return score;
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(limit) {
        this.nodes = 0;
        this.limit = limit;
        this.rich = true;
        this.b = new Int8Array(CELLS);
        this.h = new Int8Array(3);
        this.buf = Array.from({ length: 40 }, () => new Int32Array(4096));
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // color の番の局面を depth 手読む（終わっていない局面）
    nega(depth, color, alpha, beta, ply) {
        this.tick();
        const { b, h } = this;
        if (depth === 0) return evaluate(b, h, color, ply, this.rich);
        const out = this.buf[ply];
        const n = generate(b, h, color, out);
        if (n === 0) return -WIN + ply; // 置くことも動かすこともできない（負け）
        const foe = 3 - color;
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const code = out[i];
            apply(b, h, color, code);
            const v = (countOf(b, foe) + h[foe] === 0) ? WIN - ply : -this.nega(depth - 1, foe, -beta, -alpha, ply + 1);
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
 * position：{ board（長さ30。0 なし・1 白・2 黒）, hand（[白の手持ち, 黒の手持ち]）, color（手番の色）, pending（跳んだあとで、ボーナスで取る駒を選ぶ途中か）}
 * opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit }
 * 戻り値：{ scored: [{ code, score }], depth, nodes }（pending のときの code は、取るマスそのもの）
 */
export function analyze(position, opt) {
    const s = new Searcher(Infinity);
    s.rich = opt.rich !== false;
    const { b, h } = s;
    position.board.forEach((v, i) => { b[i] = v; });
    h[1] = position.hand[0];
    h[2] = position.hand[1];
    const color = position.color;
    const foe = 3 - color;
    const roots = [];
    if (position.pending) {
        const list = new Int32Array(CELLS);
        const n = piecesOn(b, foe, list);
        for (let i = 0; i < n; i++) roots.push(list[i]);
    } else {
        const out = s.buf[0];
        const n = generate(b, h, color, out);
        for (let i = 0; i < n; i++) roots.push(out[i]);
    }
    if (!roots.length) return { scored: [], depth: 0, nodes: 0 };

    // 手を打ったあとの点（相手の番から見た点を反転する）
    // avoidRepeat：同じ局面に戻って3回目になる手は、引き分け（-DRAW_CONTEMPT 点）として扱う。1度出た局面に戻る手は、少し減点（ほぼ同じ点の手があれば、新しい局面を選ぶ）
    const seen = opt.avoidRepeat && !position.pending ? position.seen : null;
    const after = (code, depth) => {
        if (position.pending) b[code] = 0;
        else apply(b, h, color, code);
        let v = (countOf(b, foe) + h[foe] === 0) ? WIN : -s.nega(depth - 1, foe, -Infinity, Infinity, 1);
        if (seen?.size) {
            const times = seen.get(positionHash(b, h[1], h[2], foe)) ?? 0;
            if (times >= 2) v = -DRAW_CONTEMPT;
            else if (times === 1) v -= 25;
        }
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

export { decode, countOf, NONE, HAND };
