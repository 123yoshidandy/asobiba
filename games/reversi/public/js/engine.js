/**
 * CPU の読みの部品（DOM に依存しない）
 * 速さのため、盤を縁つきの (n+2)×(n+2)（8×8 なら 10×10）で持ち、置く・戻すを石の山（stack）で行う
 * 盤の大きさ n は、盤の長さから決める（6・8・10）
 * 0 空き／1 黒／2 白／3 縁
 * 8×8 までの四角の盤の中盤は、石の有無を 1行8ビット（4行で1語）にまとめた形でも持ち（置く・戻すたびに直す）、置ける所と見立てをまとめて数える
 *
 * - 中盤：アルファベータ法（ネガマックス）。点はマスの重みの表＋置ける数（着手可能数）の差＋角まわり
 * - 終盤：残りの空きが決めた数以下なら、最後まで読み切って石の差を出す（置けるマスの少ない順に試す）
 * - どちらも、読む深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 * - ミゼール（opt.misere）：石の少ない方が勝ち。終局の点（石の差の向き）と、読みの先の見立てを反転する
 */

import { HEX_SIZE, HEX_CORNERS, inHex } from './rules.js';

export const WIN = 100000;
const DEFAULT_SIZE = 8;

// 縁から数えた距離（0 が縁。3 以上は同じ）の組ごとのマスの重み（角は大きく、角の隣は小さく）。8×8 では従来の表と同じになる
const WEIGHT_BY_DEPTH = { '0,0': 100, '0,1': -25, '0,2': 10, '0,3': 5, '1,1': -45, '1,2': -2, '1,3': -2, '2,2': 1, '2,3': 1, '3,3': 0 };

// 盤の大きさごとの形（添字の変換・重み・試す順・角まわり）。一度作ったら使い回す
const GEOS = new Map();

// 六角の盤（9×9 のうち61マス）の重み：角と辺を少しだけ良く見る。
// 6方向だけなので置ける所がなくなりやすく、角より「置ける数の差」が勝敗を決める（角を重くすると、でたらめに打つ相手に負けることがあった）
const HEX_CORNER = 12;
const HEX_EDGE = 3;
const HEX_MOBILITY = 12;
function hexWeight(r, c) {
    if (HEX_CORNERS.includes(r * HEX_SIZE + c)) return HEX_CORNER;
    const ring = Math.max(Math.abs(r - 4), Math.abs(c - 4), Math.abs(r - c));
    return ring === 4 ? HEX_EDGE : 0;
}

// gravity：石は下が空いていないマスにだけ置ける（below は下のマスまでの添字の差。重力がなければ 0）
function geoOf(n, gravity = false) {
    const key = gravity ? -n : n;
    let geo = GEOS.get(key);
    if (geo) return geo;
    const hex = n === HEX_SIZE;
    const stride = n + 2;
    const cells = n * n;
    const toIdx = (sq) => (Math.floor(sq / n) + 1) * stride + (sq % n) + 1;
    const toSq = (idx) => (Math.floor(idx / stride) - 1) * n + (idx % stride) - 1;
    const table = Array.from({ length: cells }, (_, sq) => {
        const r = Math.floor(sq / n);
        const c = sq % n;
        if (hex) return hexWeight(r, c);
        const dr = Math.min(3, r, n - 1 - r);
        const dc = Math.min(3, c, n - 1 - c);
        return WEIGHT_BY_DEPTH[`${Math.min(dr, dc)},${Math.max(dr, dc)}`];
    });
    const weight = new Int16Array(stride * stride);
    table.forEach((w, sq) => { weight[toIdx(sq)] = w; });
    // 角と、その隣（C・X）の組。角が埋まったら、隣の減点はなくす
    const last = n - 1;
    const corners = hex ? HEX_CORNERS.map(sq => {
        const r = Math.floor(sq / n);
        const c = sq % n;
        const near = [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, 0], [1, 1]]
            .map(([dr, dc]) => [r + dr, c + dc])
            .filter(([y, x]) => y >= 0 && y < n && x >= 0 && x < n && inHex(y, x))
            .map(([y, x]) => y * n + x);
        return [sq, ...near].map(toIdx);
    }) : [
        [0, 1, n, n + 1],
        [last, last - 1, last + n, last + n - 1],
        [last * n, last * n + 1, (last - 1) * n, (last - 1) * n + 1],
        [cells - 1, cells - 2, cells - 1 - n, cells - 2 - n]
    ].map(g => g.map(toIdx));
    // 試す順：重みの大きいマスから（枝刈りが効く）
    const order = table.map((w, sq) => [w, sq]).sort((a, b) => b[0] - a[0]).map(([, sq]) => toIdx(sq));
    const dirs = hex ? [-stride - 1, -stride, -1, 1, stride, stride + 1] : [-stride - 1, -stride, -stride + 1, -1, 1, stride - 1, stride, stride + 1];
    // order の順の、ビットの位置（行 × 8 ＋ 列）
    const spot = Uint8Array.from(order, idx => { const sq = toSq(idx); return Math.floor(sq / n) * 8 + (sq % n); });
    // 8×8 までの盤（六角は 9×9 なので含まない）で使う：添字ごとのビットの位置と、行ごとの「石の並び → 重みの合計」
    const packed = n <= 8;
    const bitOf = new Uint8Array(stride * stride);
    const rowWeight = new Int32Array(packed ? n * 256 : 0);
    if (packed) {
        table.forEach((w, sq) => { bitOf[toIdx(sq)] = Math.floor(sq / n) * 8 + (sq % n); });
        for (let r = 0; r < n; r++) {
            for (let byte = 0; byte < 1 << n; byte++) {
                for (let c = 0; c < n; c++) if (byte & (1 << c)) rowWeight[r * 256 + byte] += table[r * n + c];
            }
        }
    }
    geo = { n, cells, stride, dirs, toIdx, toSq, weight, corners, order, spot, packed, bitOf, rowWeight, below: gravity ? stride : 0 };
    GEOS.set(key, geo);
    return geo;
}

const sizeOf = (board) => Math.round(Math.sqrt(board.length));

export function toBoard(board, n = sizeOf(board)) {
    const geo = geoOf(n);
    const b = new Int8Array(geo.stride * geo.stride).fill(3);
    board.forEach((s, sq) => { b[geo.toIdx(sq)] = s; });
    return b;
}

function canMove(b, idx, me, opp, dirs, below = 0) {
    if (b[idx] !== 0 || (below && b[idx + below] === 0)) return false;
    for (let d = 0; d < dirs.length; d++) {
        const dir = dirs[d];
        let i = idx + dir;
        if (b[i] !== opp) continue;
        i += dir;
        while (b[i] === opp) i += dir;
        if ((b[i] & 3) === me) return true;
    }
    return false;
}

// 置く。返した石を stack[top..] に積み、返した数を返す（0 なら置けない。盤は変えない）
function doMove(b, idx, me, opp, stack, top, dirs) {
    let n = 0;
    for (let d = 0; d < dirs.length; d++) {
        const dir = dirs[d];
        let i = idx + dir;
        let k = 0;
        while (b[i] === opp) { i += dir; k++; }
        if (k && (b[i] & 3) === me) {
            i = idx + dir;
            while (b[i] === opp) { b[i] = me; stack[top + n++] = i; i += dir; }
        }
    }
    if (n) b[idx] = me;
    return n;
}

function undoMove(b, idx, opp, stack, top, n) {
    b[idx] = 0;
    for (let k = 0; k < n; k++) b[stack[top + k]] = opp;
}

// me の置ける数 − opp の置ける数を、盤を1回なめて出す
function mobilityDiff(b, me, opp, geo) {
    const { order, dirs, below, cells } = geo;
    const count = dirs.length;
    let diff = 0;
    for (let k = 0; k < cells; k++) {
        const idx = order[k];
        if (b[idx] !== 0 || (below && b[idx + below] === 0)) continue;
        let mine = false;
        let theirs = false;
        for (let d = 0; d < count; d++) {
            const dir = dirs[d];
            let i = idx + dir;
            const first = b[i];
            if (first === opp) {
                if (mine) continue;
                do i += dir; while (b[i] === opp);
                if ((b[i] & 3) === me) { mine = true; if (theirs) break; }
            } else if (first === me) {
                if (theirs) continue;
                do i += dir; while (b[i] === me);
                if ((b[i] & 3) === opp) { theirs = true; if (mine) break; }
            }
        }
        if (mine) diff++;
        if (theirs) diff--;
    }
    return diff;
}

// 10×10 の置ける数の差は、行ごとのビット（列がビット）にまとめて数える
const EMPTY10 = new Int32Array(10);
const ANY = [new Int32Array(10), new Int32Array(10)];     // その色の石（返されない石も含む。はさむ端になる）
const PLAIN = [new Int32Array(10), new Int32Array(10)];   // その色の、返せる石
const FOUND = new Int32Array(10);

function mobility10(own, foe) {
    // 横
    for (let r = 0; r < 10; r++) {
        const o = own[r], p = foe[r];
        let x = p & (o << 1), y = p & (o >>> 1);
        for (let k = 0; k < 7 && (x | y); k++) {
            const nx = x | (p & (x << 1)), ny = y | (p & (y >>> 1));
            if (nx === x && ny === y) break;
            x = nx;
            y = ny;
        }
        FOUND[r] = (x << 1) | (y >>> 1);
    }
    // 縦と斜め：上の行から下へ、下の行から上へ。a・b・c は、前の行の「はさみ始めた相手の石」
    for (let r = 0, a = 0, b = 0, c = 0, last = 0; r < 10; r++) {
        FOUND[r] |= a | (b << 1) | (c >>> 1);
        const p = foe[r];
        a = (a | last) & p;
        b = ((b << 1) | (last << 1)) & p;
        c = ((c >>> 1) | (last >>> 1)) & p;
        last = own[r];
    }
    for (let r = 9, a = 0, b = 0, c = 0, last = 0; r >= 0; r--) {
        FOUND[r] |= a | (b << 1) | (c >>> 1);
        const p = foe[r];
        a = (a | last) & p;
        b = ((b << 1) | (last << 1)) & p;
        c = ((c >>> 1) | (last >>> 1)) & p;
        last = own[r];
    }
    let n = 0;
    for (let r = 0; r < 10; r++) n += popcount(FOUND[r] & EMPTY10[r]);
    return n;
}

function mobilityDiff10(b, me, opp, geo) {
    const mine = ANY[0], minePlain = PLAIN[0], theirs = ANY[1], theirsPlain = PLAIN[1];
    for (let r = 0, idx = 13; r < 10; r++, idx += 2) {
        let empty = 0, a = 0, ap = 0, t = 0, tp = 0;
        for (let c = 0; c < 10; c++, idx++) {
            const s = b[idx];
            if (s === 0) empty |= 1 << c;
            else if (s !== 3) {
                const color = s & 3;
                if (color === me) { a |= 1 << c; if (s === me) ap |= 1 << c; }
                else if (color === opp) { t |= 1 << c; if (s === opp) tp |= 1 << c; }
            }
        }
        EMPTY10[r] = empty;
        mine[r] = a; minePlain[r] = ap; theirs[r] = t; theirsPlain[r] = tp;
    }
    // 重力があれば、下の行が空いているマスには置けない
    if (geo.below) for (let r = 0; r < 9; r++) EMPTY10[r] &= ~EMPTY10[r + 1];
    return mobility10(mine, theirsPlain) - mobility10(theirs, minePlain);
}

const popcount = (x) => {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return Math.imul((x + (x >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
};

// 置けるマスの2語（bitMoves の結果）
let movesLo = 0;
let movesHi = 0;

// 自分の石（own）から、相手の石（foe。返せるもの）を1つ以上はさんで、空き（empty）に届くマスを、8方向ぶん movesLo・movesHi に出す
function bitMoves(ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi) {
    movesLo = 0;
    movesHi = 0;
    // ビットの番号が増える向きと減る向き。mask は、左右の端を回り込んだ分を消す
    up(1, 0xFEFEFEFE, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi);
    up(7, 0x7F7F7F7F, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi);
    up(8, -1, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi);
    up(9, 0xFEFEFEFE, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi);
    down(1, 0x7F7F7F7F, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi);
    down(7, 0xFEFEFEFE, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi);
    down(8, -1, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi);
    down(9, 0x7F7F7F7F, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi);
}

function up(k, mask, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi) {
    let lo = (ownLo << k) & mask & foeLo;
    let hi = ((ownHi << k) | (ownLo >>> (32 - k))) & mask & foeHi;
    if (!(lo | hi)) return;
    for (;;) {
        const nextLo = lo | ((lo << k) & mask & foeLo);
        const nextHi = hi | (((hi << k) | (lo >>> (32 - k))) & mask & foeHi);
        if (nextLo === lo && nextHi === hi) break;
        lo = nextLo;
        hi = nextHi;
    }
    movesLo |= (lo << k) & mask & emptyLo;
    movesHi |= ((hi << k) | (lo >>> (32 - k))) & mask & emptyHi;
}

function down(k, mask, ownLo, ownHi, foeLo, foeHi, emptyLo, emptyHi) {
    let lo = ((ownLo >>> k) | (ownHi << (32 - k))) & mask & foeLo;
    let hi = (ownHi >>> k) & mask & foeHi;
    if (!(lo | hi)) return;
    for (;;) {
        const nextLo = lo | (((lo >>> k) | (hi << (32 - k))) & mask & foeLo);
        const nextHi = hi | ((hi >>> k) & mask & foeHi);
        if (nextLo === lo && nextHi === hi) break;
        lo = nextLo;
        hi = nextHi;
    }
    movesLo |= ((lo >>> k) | (hi << (32 - k))) & mask & emptyLo;
    movesHi |= (hi >>> k) & mask & emptyHi;
}

// ビットの形の盤：[黒の色の石, 白の色の石, 返せる黒, 返せる白, 空き] を2語ずつ。planes は evaluate の作業用
const planes = new Int32Array(10);

function pack(b, geo, out) {
    const { order, spot } = geo;
    out.fill(0);
    for (let k = 0, cells = geo.cells; k < cells; k++) {
        const s = b[order[k]];
        const word = spot[k] >> 5, bit = 1 << (spot[k] & 31);
        if (s === 0) out[8 + word] |= bit;
        else if (s !== 3) {
            const color = s & 3;
            out[(color - 1) * 2 + word] |= bit;
            if (s === color) out[4 + (color - 1) * 2 + word] |= bit;
        }
    }
    return out;
}

// color の置けるマスを movesLo・movesHi に出す。重力があれば、下（次の行）が空いていないマスだけ
function legalBits(bits, color, below) {
    const mine = (color - 1) * 2, theirs = 2 - mine;
    let emptyLo = bits[8], emptyHi = bits[9];
    if (below) {
        const underLo = (emptyLo >>> 8) | (emptyHi << 24);
        const underHi = emptyHi >>> 8;
        emptyLo &= ~underLo;
        emptyHi &= ~underHi;
    }
    bitMoves(bits[mine], bits[mine + 1], bits[4 + theirs], bits[5 + theirs], emptyLo, emptyHi);
}

// 角が埋まっていれば、その隣の重みは消す（足しすぎた分を戻す）
function cornerAdjust(b, me, opp, geo) {
    const { corners, weight } = geo;
    let score = 0;
    for (let g = 0; g < corners.length; g++) {
        const group = corners[g];
        if (!b[group[0]]) continue;
        for (let j = 1; j < group.length; j++) {
            const idx = group[j];
            const s = b[idx];
            if (s === 3) continue;
            const color = s & 3;
            if (color === me) score -= weight[idx];
            else if (color === opp) score += weight[idx];
        }
    }
    return score;
}

// ビットの形から出す見立て（evaluate と同じ値）
function packedScore(b, bits, me, opp, geo, misere) {
    const { rowWeight, n, below } = geo;
    const mine = (me - 1) * 2, theirs = (opp - 1) * 2;
    let score = cornerAdjust(b, me, opp, geo);
    const mineLo = bits[mine], mineHi = bits[mine + 1], theirLo = bits[theirs], theirHi = bits[theirs + 1];
    for (let r = 0; r < n; r++) {
        const shift = (r & 3) * 8;
        score += rowWeight[r * 256 + (((r < 4 ? mineLo : mineHi) >>> shift) & 255)] - rowWeight[r * 256 + (((r < 4 ? theirLo : theirHi) >>> shift) & 255)];
    }
    legalBits(bits, me, below);
    let moves = popcount(movesLo) + popcount(movesHi);
    legalBits(bits, opp, below);
    moves -= popcount(movesLo) + popcount(movesHi);
    if (misere) return -score / 2 - 4 * (popcount(mineLo) + popcount(mineHi) - popcount(theirLo) - popcount(theirHi)) + 6 * moves;
    return score + 8 * moves;
}

function discDiff(b, me, geo) {
    let d = 0;
    for (let k = 0; k < geo.cells; k++) {
        const s = b[geo.order[k]];
        if (s && s !== 3) d += (s & 3) === me ? 1 : -1;  // 3 は縁と穴。4以上は返されない石（下の2ビットが色）
    }
    return d;
}

// 手番 me から見た局面の点
// ミゼールは、マスの重みを逆にし（角は取られると返らない石になり、少ない方が勝ちでは重荷になる）、石の差も少ない方を良しとする。
// 置ける数の差だけは同じ向きに数える（選べる手が多いほど、石を増やす手を避けられる）
export function evaluate(b, me, opp, n = DEFAULT_SIZE, misere = false, gravity = false) {
    const geo = geoOf(n, gravity);
    if (geo.packed) return packedScore(b, pack(b, geo, planes), me, opp, geo, misere);
    const { order, weight } = geo;
    let score = 0;
    let discs = 0;
    for (let k = 0, cells = geo.cells; k < cells; k++) {
        const idx = order[k];
        const s = b[idx];
        if (s === 0 || s === 3) continue;  // 空きと、縁・穴
        const color = s & 3;
        if (color === me) { score += weight[idx]; discs++; }
        else if (color === opp) { score -= weight[idx]; discs--; }
    }
    score += cornerAdjust(b, me, opp, geo);
    const moves = n === 10 ? mobilityDiff10(b, me, opp, geo) : mobilityDiff(b, me, opp, geo);
    if (misere) return -score / 2 - 4 * discs + 6 * moves;
    if (n === HEX_SIZE) return score + discs + HEX_MOBILITY * moves;
    return score + 8 * moves;
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(limit, geo, misere) {
        this.nodes = 0;
        this.limit = limit;
        this.geo = geo;
        this.misere = misere;
        this.stack = new Int16Array(geo.cells * geo.cells);
        this.bits = geo.packed ? new Int32Array(10) : null;
    }

    // 中盤の読みを始める前に、盤をビットの形に写す
    load(b) {
        if (this.bits) pack(b, this.geo, this.bits);
    }

    // idx に me が置いて stack の top から count 枚を返した分を、ビットの形に写す（もう一度呼ぶと戻る）
    flip(idx, me, top, count) {
        const { bits, stack } = this;
        const { bitOf } = this.geo;
        let lo = 0, hi = 0;
        for (let k = top; k < top + count; k++) {
            const spot = bitOf[stack[k]];
            if (spot < 32) lo |= 1 << spot;
            else hi |= 1 << (spot - 32);
        }
        const spot = bitOf[idx];
        const placedLo = spot < 32 ? 1 << spot : 0;
        const placedHi = spot < 32 ? 0 : 1 << (spot - 32);
        const mine = (me - 1) * 2, theirs = 2 - mine;
        bits[mine] ^= lo | placedLo;
        bits[mine + 1] ^= hi | placedHi;
        bits[4 + mine] ^= lo | placedLo;
        bits[5 + mine] ^= hi | placedHi;
        bits[theirs] ^= lo;
        bits[theirs + 1] ^= hi;
        bits[4 + theirs] ^= lo;
        bits[5 + theirs] ^= hi;
        bits[8] ^= placedLo;
        bits[9] ^= placedHi;
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // 終局の石の差（手番 me から見て、勝っていれば正。ミゼールは少ない方が勝ちなので向きが逆）
    margin(b, me) {
        const d = discDiff(b, me, this.geo);
        return this.misere ? -d : d;
    }

    finalScore(b, me) {
        const d = this.margin(b, me);
        return d > 0 ? WIN + d : d < 0 ? -WIN + d : 0;
    }

    // 中盤の読み
    midgame(b, me, opp, depth, alpha, beta, passed, top) {
        this.tick();
        const { geo, bits } = this;
        if (depth === 0) return bits ? packedScore(b, bits, me, opp, geo, this.misere) : evaluate(b, me, opp, geo.n, this.misere, geo.below > 0);
        let best = -Infinity;
        let moved = false;
        // ビットの形があれば、置けるマスを先にまとめて出し、ほかは試さない
        let legalLo = 0, legalHi = 0;
        if (bits) {
            legalBits(bits, me, geo.below);
            legalLo = movesLo;
            legalHi = movesHi;
        }
        for (let k = 0; k < geo.cells; k++) {
            const idx = geo.order[k];
            if (bits) {
                const spot = geo.spot[k];
                if (!((spot < 32 ? legalLo >>> spot : legalHi >>> (spot - 32)) & 1)) continue;
            } else if (b[idx] !== 0 || (geo.below && b[idx + geo.below] === 0)) continue;
            const n = doMove(b, idx, me, opp, this.stack, top, geo.dirs);
            if (!n) continue;
            moved = true;
            if (bits) this.flip(idx, me, top, n);
            const v = -this.midgame(b, opp, me, depth - 1, -beta, -alpha, false, top + n);
            if (bits) this.flip(idx, me, top, n);
            undoMove(b, idx, opp, this.stack, top, n);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        if (!moved) {
            if (passed) return this.finalScore(b, me);
            return -this.midgame(b, opp, me, depth, -beta, -alpha, true, top);
        }
        return best;
    }

    // 終盤の読み切り（石の差。勝ち負けの点は付けない）
    endgame(b, me, opp, alpha, beta, passed, top, empties) {
        this.tick();
        const { geo } = this;
        // 試す手を集める。空きが多いうちは、相手の置ける数の少ない順に並べる
        const list = [];
        const { empty } = this;
        for (let k = 0; k < empty.length; k++) {
            const idx = empty[k];
            if (b[idx] === 0 && canMove(b, idx, me, opp, geo.dirs, geo.below)) list.push(idx);
        }
        if (!list.length) {
            if (passed) return this.margin(b, me);
            return -this.endgame(b, opp, me, -beta, -alpha, true, top, empties);
        }
        if (empties > 6 && list.length > 1) {
            const keyed = list.map(idx => {
                const n = doMove(b, idx, me, opp, this.stack, top, geo.dirs);
                let m = 0;   // 相手の置ける数
                for (let k = 0; k < empty.length; k++) if (canMove(b, empty[k], opp, me, geo.dirs, geo.below)) m++;
                undoMove(b, idx, opp, this.stack, top, n);
                return [m, idx];
            });
            keyed.sort((x, y) => x[0] - y[0]);
            for (let i = 0; i < keyed.length; i++) list[i] = keyed[i][1];
        }
        let best = -Infinity;
        for (const idx of list) {
            const n = doMove(b, idx, me, opp, this.stack, top, geo.dirs);
            const v = empties === 1 ? this.margin(b, me) : -this.endgame(b, opp, me, -beta, -alpha, false, top + n, empties - 1);
            undoMove(b, idx, opp, this.stack, top, n);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }
}

/**
 * 根の手それぞれの点
 * board：盤（長さから大きさを決める）、color：手番の色、opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit, exact（読み切る空きの数）, exactLimit, misere（少ない方が勝ち） }
 * 戻り値：{ scored: [{ sq, score }], depth, exact（読み切ったか）, nodes }
 *   読み切ったとき、score は石の差（勝ちなら WIN を足す。ミゼールは、少ない方が勝ちの向き）。中盤では局面の点
 */
export function analyze(board, color, opt) {
    const me = color;
    const opp = 3 - color;
    const geo = geoOf(sizeOf(board), Boolean(opt.gravity));
    const misere = Boolean(opt.misere);
    const b = toBoard(board, geo.n);
    const roots = [];
    for (let k = 0; k < geo.cells; k++) if (canMove(b, geo.order[k], me, opp, geo.dirs, geo.below)) roots.push(geo.order[k]);
    if (!roots.length) return { scored: [], depth: 0, exact: false, nodes: 0 };
    const empties = board.filter(s => s === 0).length;
    let nodes = 0;

    // 終盤：読み切る
    if (empties <= opt.exact) {
        const s = new Searcher(opt.exactLimit ?? Infinity, geo, misere);
        // 読み切りの間に打てるのは、いま空いているマスだけ（試す順のまま）
        s.empty = geo.order.filter(idx => b[idx] === 0);
        try {
            let alpha = -Infinity;
            const scored = roots.map(idx => {
                const n = doMove(b, idx, me, opp, s.stack, 0, geo.dirs);
                // 一番良い手より 1 以上悪い手は、上限だけ分かればよい
                const v = -s.endgame(b, opp, me, -Infinity, -alpha + 1, false, n, empties - 1);
                undoMove(b, idx, opp, s.stack, 0, n);
                if (v > alpha) alpha = v;
                return { sq: geo.toSq(idx), score: v > 0 ? WIN + v : v < 0 ? -WIN + v : 0 };
            });
            return { scored, depth: empties, exact: true, nodes: s.nodes };
        } catch (error) {
            if (error !== ABORT) throw error;
            // 読み切れなかった。途中の盤を作り直して、中盤の読みに切り替える
            nodes += s.nodes;
            b.set(toBoard(board, geo.n));
        }
    }

    // 中盤：決めた深さまでは必ず読み、そのあとは上限まで1手ずつ深くする
    // 読み切りをあきらめたときは、そこで読んだ局面の数も上限に数える（読み切りと中盤の読みを足して長くならないように）
    let scored = roots.map(idx => ({ idx, score: 0 }));
    let reached = 0;
    const s = new Searcher(Infinity, geo, misere);
    s.nodes = nodes;
    for (let d = 1; d <= (opt.maxDepth ?? opt.depth); d++) {
        s.limit = d > opt.depth ? (opt.nodeLimit ?? Infinity) : Infinity;
        const order = [...scored].sort((x, y) => y.score - x.score);
        let alpha = -Infinity;
        try {
            scored = order.map(({ idx }) => {
                const n = doMove(b, idx, me, opp, s.stack, 0, geo.dirs);
                s.load(b);
                const v = -s.midgame(b, opp, me, d - 1, -Infinity, -alpha + (opt.margin ?? 1), false, n);
                undoMove(b, idx, opp, s.stack, 0, n);
                if (v > alpha) alpha = v;
                return { idx, score: v };
            });
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            // 途中の読みは捨てる（盤は stack から戻っていないので、作り直す）
            b.set(toBoard(board, geo.n));
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored: scored.map(({ idx, score }) => ({ sq: geo.toSq(idx), score })), depth: reached, exact: false, nodes: s.nodes };
}

// 確かめ用：枝刈りなしで最後まで読んだ石の差（テストで読み切りの正しさを比べる。ミゼールは少ない方が勝ちの向き）
export function bruteForce(board, color, { misere = false, gravity = false } = {}) {
    const geo = geoOf(sizeOf(board), gravity);
    const b = toBoard(board, geo.n);
    const stack = new Int16Array(geo.cells * geo.cells);
    const margin = (me) => (misere ? -discDiff(b, me, geo) : discDiff(b, me, geo));
    const walk = (me, opp, passed, top) => {
        let best = -Infinity;
        for (let k = 0; k < geo.cells; k++) {
            const idx = geo.order[k];
            if (b[idx] !== 0 || (geo.below && b[idx + geo.below] === 0)) continue;
            const n = doMove(b, idx, me, opp, stack, top, geo.dirs);
            if (!n) continue;
            const v = -walk(opp, me, false, top + n);
            undoMove(b, idx, opp, stack, top, n);
            if (v > best) best = v;
        }
        if (best === -Infinity) return passed ? margin(me) : -walk(opp, me, true, top);
        return best;
    };
    return walk(color, 3 - color, false, 0);
}

export { canMove, doMove, geoOf };
