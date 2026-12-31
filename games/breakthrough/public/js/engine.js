/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(n*n)（0 空き／1 橙／2 紫。マスの番号は rules.js と同じ）。手は from*64+to の整数。駒を動かす・戻すを1手ずつ行う
 * 評価は、色ごとの駒の有無を 1行8ビット（4行で1語）にまとめた形でまとめて数える（読みの中では、駒を動かすたびに直す）
 *
 * 評価（橙・紫のどちらから見ても同じ式。大きいほど自分が有利）
 * - 駒の数：1個 100
 * - 前進度：進んだ列ほど加点（最奥の1つ手前は大きく）。自陣の最後列の駒は、守りとして少し加点
 * - 守り：自分の駒の斜め後ろに味方がいれば加点。取られうる数が守りの数より多ければ減点（取り返せない駒）
 * - 桂馬跳び（knight）では、守り・取られうる数・抜けた駒を桂馬の利きで数え、最奥に一跳びで届く2列を大きく加点する
 * - 脅威：前に相手の駒が（左右1列を含めて）1つもいない駒は、止めにくい「抜けた駒」として、進んだ分だけ加点
 *
 * 探索：アルファベータ法（ネガマックス）。最奥に届く手は最優先、次に取る手。葉では、取る手だけをさらに読む（静止探索）。
 * 相手が次の1手で最奥に届くときは、その駒を取る手以外は負けなので、取る手だけを読む（取れなければ負け）
 * 読む量は深さで決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { ORANGE, VIOLET, KNIGHT_STEPS } from './rules.js';

export const WIN = 100000;
const PIECE = 100;

export const toBoard = (board) => Int8Array.from(board);

// 盤の大きさと動き方ごとの表。行き先や利きのマスは先に並べておく（読みの中で配列を作らない）
const geos = new Map();
function geoOf(n, knight) {
    const key = knight ? -n : n;
    let geo = geos.get(key);
    if (geo) return geo;
    const offsets = knight ? KNIGHT_STEPS : [[1, -1], [1, 1]];   // （前の行数, 横）
    const inside = (r, c) => r >= 0 && r < n && c >= 0 && c < n;
    const squares = (make) => [null, ORANGE, VIOLET].map(p => p && Array.from({ length: n * n }, (_, sq) => Int16Array.from(make(p, (sq / n) | 0, sq % n))));
    geo = {
        advance: advanceTable(n, knight ? 3 : 2),
        side: knight ? 2 : 1,   // 抜けた駒を見る、左右の列の幅
        // 動ける先の候補。まっすぐ前（空きにだけ動ける）は、下の 64 の位を立てる
        targets: squares((p, r, col) => (knight ? KNIGHT_STEPS : [[1, -1], [1, 0], [1, 1]])
            .filter(([dr, dc]) => inside(r + stepOf(p) * dr, col + dc))
            .map(([dr, dc]) => (r + stepOf(p) * dr) * n + col + dc + (!knight && dc === 0 ? 64 : 0))),
        offsets,
        value: Int32Array.from({ length: n }, (_, a) => PIECE + advanceTable(n, knight ? 3 : 2)[a]),
        // 列をずらすとき、隣の行へはみ出したビットを消す
        keep: [-2, -1, 0, 1, 2].map(dc => ((((1 << n) - 1) & (dc > 0 ? (1 << (n - dc)) - 1 : ~((1 << -dc) - 1))) * 0x01010101) | 0)
    };
    geos.set(key, geo);
    return geo;
}

const advanceTable = (n, reach) => Int32Array.from({ length: n }, (_, a) => (a === 0 ? 6 : a >= n - reach ? 140 : 4 * a + a * a));

const stepOf = (p) => (p === ORANGE ? -1 : 1);

// 盤を、色ごとの2語にする：[橙の0〜3行, 橙の4〜7行, 紫の0〜3行, 紫の4〜7行]。行 r の列 col は、(r % 4) * 8 + col ビット目
function bitsOf(b, n, out) {
    out.fill(0);
    for (let sq = 0, r = 0; r < n; r++) {
        for (let col = 0; col < n; col++, sq++) {
            const c = b[sq];
            if (c) out[(c - 1) * 2 + (r >> 2)] |= 1 << ((r & 3) * 8 + col);
        }
    }
    return out;
}

const popcount = (x) => {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return Math.imul((x + (x >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
};

// 作業用：利きの向き（最大4つ）ごとに、「そのマスから見て、そこに駒がある」マスの2語
const defend = new Int32Array(8);
const attack = new Int32Array(8);

// (rows, cols) だけずれた先に駒があるマスを out[at], out[at + 1] に書く
function shifted(lo, hi, rows, cols, keep, out, at) {
    // 行：そのマスの rows 行先を見る
    if (rows > 0) {
        const bits = rows * 8;
        lo = (lo >>> bits) | (hi << (32 - bits));
        hi >>>= bits;
    } else {
        const bits = -rows * 8;
        hi = (hi << bits) | (lo >>> (32 - bits));
        lo <<= bits;
    }
    // 列：cols 列先を見る
    const mask = keep[2 + cols];
    if (cols > 0) {
        lo >>>= cols;
        hi >>>= cols;
    } else if (cols < 0) {
        lo <<= -cols;
        hi <<= -cols;
    }
    out[at] = lo & mask;
    out[at + 1] = hi & mask;
}

// 橙の点 − 紫の点（片方の色のぶん）
function sideScore(bits, n, geo, c) {
    const { offsets, value, side, keep } = geo;
    const mine = (c - 1) * 2;
    const theirs = 2 - mine;
    const lo = bits[mine], hi = bits[mine + 1];
    const otherLo = bits[theirs], otherHi = bits[theirs + 1];
    const fw = c === ORANGE ? -1 : 1;
    let score = 0;
    // 守り（味方の数を足す）と、取られうる数
    let hitLo = 0, hitHi = 0;
    for (let i = 0; i < offsets.length; i++) {
        const dr = offsets[i][0], dc = offsets[i][1];
        shifted(lo, hi, -fw * dr, dc, keep, defend, i * 2);
        shifted(otherLo, otherHi, fw * dr, dc, keep, attack, i * 2);
        score += 3 * (popcount(lo & defend[i * 2]) + popcount(hi & defend[i * 2 + 1]));
        hitLo |= attack[i * 2];
        hitHi |= attack[i * 2 + 1];
    }
    // 利きが守りより多い駒を減点する
    for (let word = 0; word < 2; word++) {
        let rest = word ? hi & hitHi : lo & hitLo;
        while (rest) {
            const bit = rest & -rest;
            rest ^= bit;
            let att = 0, def = 0;
            for (let i = 0; i < offsets.length; i++) {
                if (attack[i * 2 + word] & bit) att++;
                if (defend[i * 2 + word] & bit) def++;
            }
            if (att > def) score -= 12 * (att - def);
        }
    }
    // 抜けた駒：前に相手の駒が、左右の列を含めて1つもいないマスを出すために、相手の駒を手前の行へ広げる
    let wallLo, wallHi;
    if (c === ORANGE) {
        wallHi = (otherHi << 8) | (otherLo >>> 24);
        wallLo = otherLo << 8;
        wallLo |= wallLo << 8;
        wallLo |= wallLo << 16;
        wallHi |= wallHi << 8;
        wallHi |= wallHi << 16;
        wallHi |= Math.imul(wallLo >>> 24, 0x01010101);
    } else {
        wallLo = (otherLo >>> 8) | (otherHi << 24);
        wallHi = otherHi >>> 8;
        wallHi |= wallHi >>> 8;
        wallHi |= wallHi >>> 16;
        wallLo |= wallLo >>> 8;
        wallLo |= wallLo >>> 16;
        wallLo |= Math.imul(wallHi & 255, 0x01010101);
    }
    for (let k = 1; k <= side; k++) {
        const wideLo = ((wallLo >>> 1) & keep[3]) | ((wallLo << 1) & keep[1]);
        const wideHi = ((wallHi >>> 1) & keep[3]) | ((wallHi << 1) & keep[1]);
        wallLo |= wideLo;
        wallHi |= wideHi;
    }
    const freeLo = lo & ~wallLo, freeHi = hi & ~wallHi;
    // 行ごと：駒の数と前進度、抜けた駒の加点
    for (let r = 0; r < n; r++) {
        const shift = (r & 3) * 8;
        const row = ((r < 4 ? lo : hi) >>> shift) & 255;
        if (!row) continue;
        const adv = c === ORANGE ? n - 1 - r : r;
        score += popcount(row) * value[adv];
        const free = ((r < 4 ? freeLo : freeHi) >>> shift) & 255;
        if (free) score += popcount(free) * (10 + 6 * adv);
    }
    return score;
}

const score = (bits, n, p, geo) => {
    const diff = sideScore(bits, n, geo, ORANGE) - sideScore(bits, n, geo, VIOLET);
    return p === ORANGE ? diff : -diff;
};

const scratch = new Int32Array(4);

// p から見た静的な評価
export function evaluate(b, n, p, knight = false) {
    return score(bitsOf(b, n, scratch), n, p, geoOf(n, knight));
}

// 手を作る作業用。読みの深さ（手数）ごとに 128 手ぶんの場所を使う
const SLOT = 128;
const stack = new Int16Array(SLOT * 128);
const goals = new Int16Array(SLOT);
const caps = new Int16Array(SLOT);
const quiet = new Int16Array(SLOT);

// p の手を、最奥に届く手・取る手・ほかの順に stack の base から並べ、手の数を返す（capsOnly：取る手だけ）
function fillMoves(b, n, p, capsOnly, knight, base) {
    const table = geoOf(n, knight).targets[p];
    let g = 0, c = 0, q = 0;
    const goalRow = p === ORANGE ? 0 : n - 1;
    const goalFrom = goalRow * n;
    const goalTo = goalFrom + n;
    const total = n * n;
    // 進んだ駒から先に調べる（よい手が早く見つかり、枝刈りが効く）
    for (let i = 0; i < total; i++) {
        const sq = p === ORANGE ? i : total - 1 - i;
        if (b[sq] !== p) continue;
        const list = table[sq];
        for (let k = 0; k < list.length; k++) {
            const code = list[k];
            const to = code & 63;
            const v = b[to];
            if (v === p || (capsOnly && !v) || (code >= 64 && v)) continue;
            const mv = (sq << 6) | to;
            if (to >= goalFrom && to < goalTo) goals[g++] = mv;
            else if (v) caps[c++] = mv;
            else quiet[q++] = mv;
        }
    }
    let size = base;
    for (let i = 0; i < g; i++) stack[size++] = goals[i];
    for (let i = 0; i < c; i++) stack[size++] = caps[i];
    for (let i = 0; i < q; i++) stack[size++] = quiet[i];
    return size - base;
}

export function genMoves(b, n, p, capsOnly = false, knight = false) {
    const size = fillMoves(b, n, p, capsOnly, knight, 0);
    return Array.from(stack.subarray(0, size));
}

const fromOf = (mv) => mv >> 6;
const toOf = (mv) => mv & 63;

class Search {
    constructor(b, n, knight = false) {
        this.knight = knight;
        this.b = b;
        this.n = n;
        this.nodes = 0;
        this.count = [0, 0, 0];
        for (let i = 0; i < n * n; i++) if (b[i]) this.count[b[i]]++;
        this.geo = geoOf(n, knight);
        this.bits = bitsOf(b, n, new Int32Array(4));
    }

    // マス sq の p の駒を置く・外す（bits を直す）
    flip(sq, p) {
        const r = (sq / this.n) | 0;
        this.bits[(p - 1) * 2 + (r >> 2)] ^= 1 << ((r & 3) * 8 + sq - r * this.n);
    }

    standing(p) {
        return score(this.bits, this.n, p, this.geo);
    }

    reachesGoal(mv, p) {
        const row = (toOf(mv) / this.n) | 0;
        return row === (p === ORANGE ? 0 : this.n - 1);
    }

    make(mv, p) {
        const to = toOf(mv);
        const captured = this.b[to];
        this.b[to] = p;
        this.b[fromOf(mv)] = 0;
        this.flip(fromOf(mv), p);
        this.flip(to, p);
        if (captured) {
            this.count[captured]--;
            this.flip(to, captured);
        }
        return captured;
    }

    unmake(mv, p, captured) {
        this.b[fromOf(mv)] = p;
        this.b[toOf(mv)] = captured;
        this.flip(fromOf(mv), p);
        this.flip(toOf(mv), p);
        if (captured) {
            this.count[captured]++;
            this.flip(toOf(mv), captured);
        }
    }

    // 次の1手で最奥に届ける駒が、q（相手）にあるか
    threatens(q) {
        const { b, n } = this;
        const table = this.geo.targets[q];
        const goalFrom = (q === ORANGE ? 0 : n - 1) * n;
        const goalTo = goalFrom + n;
        // 最奥に一手で届く行だけを見る（ふつうは1行、桂馬跳びは2行）
        const reach = this.knight ? 2 : 1;
        const first = q === ORANGE ? n : (n - 1 - reach) * n;
        const end = q === ORANGE ? (reach + 1) * n : n * n - n;
        for (let sq = first; sq < end; sq++) {
            if (b[sq] !== q) continue;
            const list = table[sq];
            for (let k = 0; k < list.length; k++) {
                const code = list[k];
                const to = code & 63;
                if (to >= goalFrom && to < goalTo && b[to] !== q && !(code >= 64 && b[to])) return true;
            }
        }
        return false;
    }

    // 取る手だけを読む。相手が次に最奥へ届くなら、取る手が全部（取れなければ負け）
    quiesce(p, alpha, beta, ply, qd) {
        this.nodes++;
        const q = 3 - p;
        const base = ply * SLOT;
        const size = fillMoves(this.b, this.n, p, false, this.knight, base);
        if (size && this.reachesGoal(stack[base], p)) return WIN - ply;
        if (!size) return -(WIN - ply);
        const forced = this.threatens(q);
        let stand = 0;
        if (!forced) {
            stand = this.standing(p);
            if (stand >= beta) return stand;
            if (stand > alpha) alpha = stand;
            if (qd <= 0) return stand;
        }
        // 取る手だけを、順はそのままで前に詰める
        let end = base;
        for (let i = base; i < base + size; i++) if (this.b[toOf(stack[i])] === q) stack[end++] = stack[i];
        if (forced && (end === base || qd < -4)) return -(WIN - ply - 1);
        let best = -Infinity;
        for (let i = base; i < end; i++) {
            const mv = stack[i];
            const cap = this.make(mv, p);
            const value = this.count[q] === 0 ? WIN - ply - 1 : -this.quiesce(q, -beta, -alpha, ply + 1, qd - 1);
            this.unmake(mv, p, cap);
            if (value > best) best = value;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best === -Infinity ? this.standing(p) : best;
    }

    search(p, depth, alpha, beta, ply) {
        if (depth <= 0) return this.quiesce(p, alpha, beta, ply, 3);
        this.nodes++;
        const q = 3 - p;
        const base = ply * SLOT;
        const size = fillMoves(this.b, this.n, p, false, this.knight, base);
        if (!size) return -(WIN - ply);
        if (this.reachesGoal(stack[base], p)) return WIN - ply;
        let best = -Infinity;
        for (let i = base; i < base + size; i++) {
            const mv = stack[i];
            const cap = this.make(mv, p);
            const value = this.count[q] === 0 ? WIN - ply - 1 : -this.search(q, depth - 1, -beta, -alpha, ply + 1);
            this.unmake(mv, p, cap);
            if (value > best) best = value;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best;
    }
}

// color の番の局面を読んで、手の点を出す。{ scored: [{ from, to, score }], nodes }
// opt: depth（読む手数。0 なら静的な評価だけ）、exact（true なら、すべての手を同じ窓で読み、点を正確に出す）
export function analyze(board, n, color, { depth = 1, exact = true, knight = false } = {}) {
    const b = Int8Array.from(board);
    const s = new Search(b, n, knight);
    const moves = genMoves(b, n, color, false, knight);
    const other = 3 - color;
    let alpha = -Infinity;
    const scored = moves.map(mv => {
        const cap = s.make(mv, color);
        let score;
        if (s.reachesGoal(mv, color) || s.count[other] === 0) score = WIN;
        else score = -s.search(other, depth - 1 < 0 ? 0 : depth - 1, -Infinity, exact ? Infinity : -alpha, 1);
        s.unmake(mv, color, cap);
        if (score > alpha) alpha = score;
        return { from: fromOf(mv), to: toOf(mv), score };
    });
    return { scored, nodes: s.nodes };
}

export { VIOLET };
