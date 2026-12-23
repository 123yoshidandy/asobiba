/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(25)（0 なし／1 白／2 黒）、手持ちは Int8Array(3)（添字は色）。置く・動かすを1つの「手」にまとめて読む
 *   手の符号：(from << 5) | to。from 31 は手持ちから置く、from 30 は、動かせない側が相手の駒 to を取り除く
 * - アルファベータ法（ネガマックス）。取って、同じ駒でさらに取れるときは、同じ側がもう一度動かす（点の向きを変えない）
 * - 点は、駒の数の差を大きく、動ける手の数の差と、はさまれにくい駒の数の差を小さく足す。相手の駒を全部取る手は勝ち
 * - 動かせる駒が1つもない側は、相手の駒を1つ取り除く（その手を打ったあとも、同じ側が動かす）
 * - 置く間は、先まで読まず（置く間は取れない）、置いた直後の形（はさまれにくさ・角・中央の隣）の点で選ぶ
 * - 深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 */

import { CELLS, CENTER, LINES, NEIGHBORS, PIECES } from './rules.js';

export const WIN = 100000;
const PLACE = 31;
const REMOVE = 30;
const THREAT = 30;   // 取れる手1つの点（駒1つは 100）

const decode = (code) => ({ from: code >> 5, to: code & 31 });

// 中央の隣（先手が最初に動かす駒の置き場。後手はふさぐ）
const CENTER_SIDE = new Set(NEIGHBORS[CENTER]);
// 隅（絶対にはさまれない）・辺（辺に沿ってだけはさまれる）
const isCorner = (pt) => [0, 4, 20, 24].includes(pt);
const isEdge = (pt) => pt < 5 || pt >= 20 || pt % 5 === 0 || pt % 5 === 4;

// 駒 pt（color）が、まだ取られうる軸の数：縦と横のそれぞれで、両隣が盤の中にあり、どちらも自分の駒でないとき
function exposed(b, pt, color) {
    let n = 0;
    const x = pt % 5;
    const y = Math.floor(pt / 5);
    if (x > 0 && x < 4 && b[pt - 1] !== color && b[pt + 1] !== color) n++;
    if (y > 0 && y < 4 && b[pt - 5] !== color && b[pt + 5] !== color) n++;
    return n;
}

// 駒が、ある駒の取りの対象になる（相手が片側にいて、反対側が空きで相手が動いてこられる）かまでは見ず、軸の数だけで安全度を測る
function safety(b, color) {
    let s = 0;
    for (let pt = 0; pt < CELLS; pt++) if (b[pt] === color) s -= exposed(b, pt, color);
    return s;
}

// color の手を out に書き、数を返す。chain が 0 以上なら、その駒で取れる手だけ。動かせる駒が1つもないときは、取り除ける相手の駒（自分の駒の隣にある駒）
function removals(b, color, out) {
    const foe = 3 - color;
    let n = 0;
    for (let pt = 0; pt < CELLS; pt++) {
        if (b[pt] !== foe) continue;
        const around = NEIGHBORS[pt];
        for (let k = 0; k < around.length; k++) {
            if (b[around[k]] === color) { out[n++] = (REMOVE << 5) | pt; break; }
        }
    }
    return n;
}

export function generate(b, h, color, out, chain = -1) {
    let n = 0;
    if (h[color] > 0) {
        for (let pt = 0; pt < CELLS; pt++) if (b[pt] === 0 && pt !== CENTER) out[n++] = (PLACE << 5) | pt;
        return n;
    }
    const foe = 3 - color;
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color || (chain >= 0 && from !== chain)) continue;
        const around = NEIGHBORS[from];
        for (let k = 0; k < around.length; k++) {
            const to = around[k];
            if (b[to] !== 0) continue;
            if (chain >= 0) {
                const lines = LINES[to];
                let hit = false;
                for (let i = 0; i < lines.length; i++) {
                    const { near, far } = lines[i];
                    if (b[near] === foe && b[far] === color) { hit = true; break; }
                }
                if (!hit) continue;
            }
            out[n++] = (from << 5) | to;
        }
    }
    return n === 0 && chain < 0 ? removals(b, color, out) : n;
}

// 手を打って、取った駒のビット（取った駒がなければ 0）を返す
export function apply(b, h, color, code) {
    const { from, to } = decode(code);
    if (from === REMOVE) {
        b[to] = 0;
        return 1 << to;
    }
    if (from === PLACE) h[color]--;
    else b[from] = 0;
    b[to] = color;
    if (from === PLACE) return 0;
    const foe = 3 - color;
    let mask = 0;
    const lines = LINES[to];
    for (let i = 0; i < lines.length; i++) {
        const { near, far } = lines[i];
        if (b[near] === foe && b[far] === color) {
            b[near] = 0;
            mask |= 1 << near;
        }
    }
    return mask;
}

export function undo(b, h, color, code, mask = 0) {
    const { from, to } = decode(code);
    if (from !== REMOVE) {
        b[to] = 0;
        if (from === PLACE) h[color]++;
        else b[from] = color;
    }
    for (let pt = 0; mask; pt++, mask >>= 1) if (mask & 1) b[pt] = 3 - color;
}

const popcount = (n) => {
    n -= (n >> 1) & 0x55555555;
    n = (n & 0x33333333) + ((n >> 2) & 0x33333333);
    return (((n + (n >> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
};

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

// color が今、取れる手の数（動かして相手の駒をはさめる手）
function threats(b, color) {
    const foe = 3 - color;
    let n = 0;
    for (let from = 0; from < CELLS; from++) {
        if (b[from] !== color) continue;
        const around = NEIGHBORS[from];
        for (let k = 0; k < around.length; k++) {
            const to = around[k];
            if (b[to] !== 0) continue;
            const lines = LINES[to];
            for (let i = 0; i < lines.length; i++) {
                const { near, far } = lines[i];
                if (b[near] === foe && b[far] === color && far !== from) { n++; break; }
            }
        }
    }
    return n;
}

// 置く間の、1つの駒の価値
function placeValue(b, pt, color) {
    let v = 0;
    if (isCorner(pt)) v += 6;
    else if (isEdge(pt)) v += 2;
    if (CENTER_SIDE.has(pt)) v += 5;
    v -= 3 * exposed(b, pt, color);
    return v;
}

// 手番 me から見た局面の点
export function evaluate(b, h, me) {
    const foe = 3 - me;
    if (h[me] > 0 || h[foe] > 0) {
        let score = 0;
        for (let pt = 0; pt < CELLS; pt++) {
            const s = b[pt];
            if (s) score += (s === me ? 1 : -1) * placeValue(b, pt, s);
        }
        return score;
    }
    let mine = 0;
    let theirs = 0;
    for (let pt = 0; pt < CELLS; pt++) {
        if (b[pt] === me) mine++;
        else if (b[pt] === foe) theirs++;
    }
    // 駒が多いほうは、盤が空くほど有利（交換をいとわず、とどめを刺しに行く）
    return 100 * (mine - theirs) + 4 * (mine - theirs) * (2 * PIECES - mine - theirs) + 3 * (mobility(b, me) - mobility(b, foe)) + 2 * (safety(b, me) - safety(b, foe)) + THREAT * (threats(b, me) - threats(b, foe));
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(limit) {
        this.nodes = 0;
        this.limit = limit;
        this.b = new Int8Array(CELLS);
        this.h = new Int8Array(3);
        this.cnt = new Int8Array(3);   // 色ごとの盤の上の駒の数
        this.buf = Array.from({ length: 60 }, () => new Int32Array(64));
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // 手を打つ。取った駒のビットを返す（駒の数も合わせる）
    play(color, code) {
        const mask = apply(this.b, this.h, color, code);
        if (decode(code).from === PLACE) this.cnt[color]++;
        else if (mask) this.cnt[3 - color] -= popcount(mask);
        return mask;
    }

    unplay(color, code, mask) {
        undo(this.b, this.h, color, code, mask);
        if (decode(code).from === PLACE) this.cnt[color]--;
        else if (mask) this.cnt[3 - color] += popcount(mask);
    }

    // 手を打ったあとの点（打った側から見る）。mask：取った駒、to：動かした先
    after(color, code, mask, depth, alpha, beta, ply) {
        const foe = 3 - color;
        if (this.cnt[foe] === 0 && this.h[foe] === 0) return WIN - ply; // 置く段階で、相手がまだ置いていないだけのときは勝ちではない
        if ((code >> 5) === REMOVE) return this.nega(depth - 1, color, alpha, beta, ply + 1, -1); // 取り除いたあとも、同じ側が動かす
        if (mask) {
            const to = code & 31;
            const next = this.buf[ply + 1];
            if (generate(this.b, this.h, color, next, to) > 0) return this.nega(depth - 1, color, alpha, beta, ply + 1, to);
        }
        return -this.nega(depth - 1, foe, -beta, -alpha, ply + 1, -1);
    }

    // color の番の局面を depth 手読む（終わっていない局面）
    nega(depth, color, alpha, beta, ply, chain) {
        this.tick();
        const { b, h } = this;
        if (depth === 0) return evaluate(b, h, color);
        const out = this.buf[ply];
        const n = generate(b, h, color, out, chain);
        if (n === 0) return -WIN + ply; // 手がない（盤に自分の駒がない）
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const code = out[i];
            const mask = this.play(color, code);
            const v = this.after(color, code, mask, depth, alpha, beta, ply);
            this.unplay(color, code, mask);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }
}

/**
 * 根の手それぞれの点
 * position：{ board（長さ25。0 なし・1 白・2 黒）, hand（[白の手持ち, 黒の手持ち]）, color（手番の色）, chain（続けて動かす駒。なければ -1 か省略）}
 * opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit, placeDepth（置く間の深さ。省略は 1）}
 * 戻り値：{ scored: [{ code, score }], depth, nodes }
 */
export function analyze(position, opt) {
    const s = new Searcher(Infinity);
    const { b, h } = s;
    const load = () => {
        position.board.forEach((v, i) => { b[i] = v; });
        h[1] = position.hand[0];
        h[2] = position.hand[1];
        s.cnt[1] = 0;
        s.cnt[2] = 0;
        b.forEach(v => { if (v) s.cnt[v]++; });
    };
    load();
    const color = position.color;
    const chain = position.chain ?? -1;
    const placing = h[color] > 0;
    const out = s.buf[0];
    const n = generate(b, h, color, out, chain);
    const roots = Array.from(out.subarray(0, n));
    if (!roots.length) return { scored: [], depth: 0, nodes: 0 };

    const depthTo = placing ? (opt.placeDepth ?? 1) : opt.depth;
    const depthMax = placing ? depthTo : (opt.maxDepth ?? opt.depth);

    // 手を打ったあとの点
    const afterRoot = (code, depth) => {
        const mask = s.play(color, code);
        const v = s.after(color, code, mask, depth, -Infinity, Infinity, 0);
        s.unplay(color, code, mask);
        return v;
    };

    let scored = roots.map(code => ({ code, score: 0 }));
    let reached = 0;
    for (let d = 1; d <= depthMax; d++) {
        s.limit = d > depthTo ? (opt.nodeLimit ?? Infinity) : Infinity;
        s.nodes = d > depthTo ? s.nodes : 0;
        const order = [...scored].sort((x, y) => y.score - x.score);
        try {
            // 根は、すべての手を同じ窓で読む（雑音を足して選ぶので、同点の差も要る）
            scored = order.map(({ code }) => ({ code, score: afterRoot(code, d) }));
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

export { decode, PLACE, REMOVE };
