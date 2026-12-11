/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(25)（0 なし／1 白／2 黒）、手持ちは Int8Array(3)（添字は色）。置く・動かすを1つの「手」にまとめて読む
 *   手の符号：(from << 5) | to。from 31 は手持ちから置く
 * - アルファベータ法（ネガマックス）。自分の4個が勝ちの並びになる手が、いちばん高い点
 * - 点は、勝ちの並び（一直線の28・正方形の16）ごとに、相手の駒が1つも入っていない並びの自分の駒の数を足し、相手の分を引く。
 *   動ける手の数（多いほどよい）と、置く間の盤の中ほどの価値を足す
 * - 深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 */

import { CELLS, NEIGHBORS, WIN_SETS } from './rules.js';

export const WIN = 100000;
const PLACE = 31;

const decode = (code) => ({ from: code >> 5, to: code & 31 });

// 勝ちの並びの、マスの集合（ビット）と、各マスを含む並び
const MASKS = WIN_SETS.map(({ pts }) => pts.reduce((m, pt) => m | (1 << pt), 0));
const MASKS_AT = Array.from({ length: CELLS }, (_, pt) => MASKS.filter(m => m & (1 << pt)));

const popcount = (n) => {
    n -= (n >> 1) & 0x55555555;
    n = (n & 0x33333333) + ((n >> 2) & 0x33333333);
    return (((n + (n >> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
};

// 盤の中ほどほど高い（置く間の価値）。中央 4、その周り 3、端 2…
const CENTER = Array.from({ length: CELLS }, (_, pt) => 4 - Math.max(Math.abs((pt % 5) - 2), Math.abs(Math.floor(pt / 5) - 2)));
// 相手の駒が入っていない並びの、自分の駒の数ごとの点
const LINE_SCORE = [0, 3, 20, 160];

const maskOf = (b, color) => {
    let m = 0;
    for (let pt = 0; pt < CELLS; pt++) if (b[pt] === color) m |= 1 << pt;
    return m;
};

// color の駒が to にあるとき、勝ちの並びになるか（mask は color の駒のビット）
const winsAt = (mask, to) => {
    const list = MASKS_AT[to];
    for (let i = 0; i < list.length; i++) if ((mask & list[i]) === list[i]) return true;
    return false;
};

// color の手を out に書き、数を返す
export function generate(b, h, color, out) {
    let n = 0;
    if (h[color] > 0) {
        for (let pt = 0; pt < CELLS; pt++) if (b[pt] === 0) out[n++] = (PLACE << 5) | pt;
        return n;
    }
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color) continue;
        const around = NEIGHBORS[from];
        for (let k = 0; k < around.length; k++) if (b[around[k]] === 0) out[n++] = (from << 5) | around[k];
    }
    return n;
}

export function apply(b, h, color, code) {
    const { from, to } = decode(code);
    if (from === PLACE) h[color]--;
    else b[from] = 0;
    b[to] = color;
}

export function undo(b, h, color, code) {
    const { from, to } = decode(code);
    b[to] = 0;
    if (from === PLACE) h[color]++;
    else b[from] = color;
}

// color が動かせる手の数
function mobility(b, color) {
    let n = 0;
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color) continue;
        const around = NEIGHBORS[from];
        for (let k = 0; k < around.length; k++) if (b[around[k]] === 0) n++;
    }
    return n;
}

// 手番 me から見た局面の点
export function evaluate(b, h, me) {
    const foe = 3 - me;
    const mm = maskOf(b, me);
    const fm = maskOf(b, foe);
    let score = 0;
    for (let k = 0; k < MASKS.length; k++) {
        const w = MASKS[k];
        const mine = mm & w;
        const theirs = fm & w;
        if (mine && !theirs) score += LINE_SCORE[popcount(mine)];
        else if (theirs && !mine) score -= LINE_SCORE[popcount(theirs)];
    }
    if (h[me] > 0 || h[foe] > 0) {
        for (let pt = 0; pt < CELLS; pt++) {
            const s = b[pt];
            if (s) score += (s === me ? 1 : -1) * CENTER[pt] * 2;
        }
        return score;
    }
    return score + 2 * (mobility(b, me) - mobility(b, foe));
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(limit) {
        this.nodes = 0;
        this.limit = limit;
        this.b = new Int8Array(CELLS);
        this.h = new Int8Array(3);
        this.m = new Int32Array(3);   // 色ごとの駒のビット
        this.buf = Array.from({ length: 40 }, () => new Int32Array(64));
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // 手を打つ・戻す（駒のビットも合わせる）。打って勝ちの並びができたら true
    play(color, code) {
        apply(this.b, this.h, color, code);
        const { from, to } = decode(code);
        if (from !== PLACE) this.m[color] &= ~(1 << from);
        this.m[color] |= 1 << to;
        return winsAt(this.m[color], to);
    }

    unplay(color, code) {
        undo(this.b, this.h, color, code);
        const { from, to } = decode(code);
        this.m[color] &= ~(1 << to);
        if (from !== PLACE) this.m[color] |= 1 << from;
    }

    // color の番の局面を depth 手読む（終わっていない局面）
    nega(depth, color, alpha, beta, ply) {
        this.tick();
        const { b, h } = this;
        if (depth === 0) return evaluate(b, h, color);
        const out = this.buf[ply];
        const n = generate(b, h, color, out);
        if (n === 0) return -WIN + ply; // 動かせる手がない（負け）
        const foe = 3 - color;
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const code = out[i];
            const won = this.play(color, code);
            const v = won ? WIN - ply : -this.nega(depth - 1, foe, -beta, -alpha, ply + 1);
            this.unplay(color, code);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }
}

/**
 * 根の手それぞれの点
 * position：{ board（長さ25。0 なし・1 白・2 黒）, hand（[白の手持ち, 黒の手持ち]）, color（手番の色）}
 * opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit }
 * 戻り値：{ scored: [{ code, score }], depth, nodes }
 */
export function analyze(position, opt) {
    const s = new Searcher(Infinity);
    const { b, h } = s;
    const load = () => {
        position.board.forEach((v, i) => { b[i] = v; });
        h[1] = position.hand[0];
        h[2] = position.hand[1];
        s.m[1] = maskOf(b, 1);
        s.m[2] = maskOf(b, 2);
    };
    load();
    const color = position.color;
    const foe = 3 - color;
    const out = s.buf[0];
    const n = generate(b, h, color, out);
    const roots = Array.from(out.subarray(0, n));
    if (!roots.length) return { scored: [], depth: 0, nodes: 0 };

    // 手を打ったあとの点（相手の番から見た点を反転する）
    const after = (code, depth) => {
        const won = s.play(color, code);
        const v = won ? WIN : -s.nega(depth - 1, foe, -Infinity, Infinity, 1);
        s.unplay(color, code);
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
            load();
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored, depth: reached, nodes: s.nodes };
}

export { decode, PLACE };
