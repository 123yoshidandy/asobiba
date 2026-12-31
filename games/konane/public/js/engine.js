/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(n*n)（0 空き／1 黒／2 白。マスの番号は rules.js と同じ）。陣営は 1 黒／2 白。ルールは rules.js と同じ
 * 手は from*128+to の整数。石を動かす・戻すを1手ずつ行う（飛び越えた石は戻すときに復元する）
 *
 * 評価（手番の側から見て出す。大きいほど有利）：動ける手の数の差（コナネの定石。相手を動けなくするのが勝ち）
 * 探索：アルファベータ法（ネガマックス）。動けない側が負け（引き分けはない）。読む量は深さと節の数の上限で決まり、時間は使わない
 */

export const WIN = 100000;
const MAX_PLY = 80;
const DELTAS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/**
 * 速くするため、盤は陣営ごとのビット（1マス1ビット、r*8+c の位置。下の32ビット＝0〜3段目、上の32ビット＝4〜7段目）で持つ
 */
const popcount = (x) => {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return Math.imul((x + (x >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
};
const NOT_LEFT = 0xfefefefe;  // 左端の列を除く（右へ1つ動かした後に使う）
const NOT_RIGHT = 0x7f7f7f7f; // 右端の列を除く（左へ1つ動かした後に使う）

// マスごと・向きごとの飛び先（[飛び越すマスのビット, 止まるマスのビット, 止まるマス, …]）
const RAYS = new Map();
function raysOf(n) {
    if (RAYS.has(n)) return RAYS.get(n);
    const rays = [];
    for (let from = 0; from < n * n; from++) {
        const r0 = (from / n) | 0;
        const c0 = from % n;
        for (const [dr, dc] of DELTAS) {
            const ray = [];
            for (let j = 1; ; j++) {
                const lr = r0 + dr * 2 * j;
                const lc = c0 + dc * 2 * j;
                if (lr < 0 || lr >= n || lc < 0 || lc >= n) break;
                ray.push((r0 + dr * (2 * j - 1)) * 8 + c0 + dc * (2 * j - 1), lr * 8 + lc, lr * n + lc);
            }
            rays.push(Int8Array.from(ray));
        }
    }
    RAYS.set(n, rays);
    return rays;
}

export const toBoard = (board) => Int8Array.from(board);
export const fromOf = (mv) => mv >> 7;
export const toOf = (mv) => mv & 127;

function createSearcher(board, n) {
    const cells = n * n;
    const rays = raysOf(n);
    // 手の置き場（読む深さごと）
    const moveBuf = Array.from({ length: MAX_PLY + 2 }, () => new Int32Array(160));
    const keyBuf = Array.from({ length: MAX_PLY + 2 }, () => new Int32Array(160));
    const overLo = new Int32Array(MAX_PLY + 2);
    const overHi = new Int32Array(MAX_PLY + 2);
    const hist = new Int32Array(cells * cells);
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;

    // 盤のマス・陣営ごとの石
    const lo = new Int32Array(3);
    const hi = new Int32Array(3);
    let maskLo = 0;
    let maskHi = 0;
    for (let sq = 0; sq < cells; sq++) {
        const b = ((sq / n) | 0) * 8 + (sq % n);
        const side = board[sq];
        if (b < 32) {
            maskLo |= 1 << b;
            if (side) lo[side] |= 1 << b;
        } else {
            maskHi |= 1 << b;
            if (side) hi[side] |= 1 << b;
        }
    }

    // side の手の数
    function countMoves(side) {
        const enemy = 3 - side;
        const eLo = lo[enemy], eHi = hi[enemy];
        const freeLo = maskLo & ~(lo[1] | lo[2]), freeHi = maskHi & ~(hi[1] | hi[2]);
        let k = 0;
        let a = lo[side], b = hi[side];
        while (a | b) { // 上
            const ma = ((a >>> 8) | (b << 24)) & eLo, mb = (b >>> 8) & eHi;
            a = ((ma >>> 8) | (mb << 24)) & freeLo;
            b = (mb >>> 8) & freeHi;
            k += popcount(a) + popcount(b);
        }
        a = lo[side]; b = hi[side];
        while (a | b) { // 下
            const ma = (a << 8) & eLo, mb = ((b << 8) | (a >>> 24)) & eHi;
            a = (ma << 8) & freeLo;
            b = ((mb << 8) | (ma >>> 24)) & freeHi;
            k += popcount(a) + popcount(b);
        }
        a = lo[side]; b = hi[side];
        while (a | b) { // 左
            a = (((a >>> 1) & NOT_RIGHT & eLo) >>> 1) & NOT_RIGHT & freeLo;
            b = (((b >>> 1) & NOT_RIGHT & eHi) >>> 1) & NOT_RIGHT & freeHi;
            k += popcount(a) + popcount(b);
        }
        a = lo[side]; b = hi[side];
        while (a | b) { // 右
            a = (((a << 1) & NOT_LEFT & eLo) << 1) & NOT_LEFT & freeLo;
            b = (((b << 1) & NOT_LEFT & eHi) << 1) & NOT_LEFT & freeHi;
            k += popcount(a) + popcount(b);
        }
        return k;
    }

    // side の手を moves に書いて、数を返す（動かす石のマスの順、同じ石は上・下・左・右の順、近い順）
    function generate(side, moves) {
        const enemy = 3 - side;
        const eLo = lo[enemy], eHi = hi[enemy];
        const freeLo = maskLo & ~(lo[1] | lo[2]), freeHi = maskHi & ~(hi[1] | hi[2]);
        // 1回でも飛べる石だけを調べる（止まるマスの側から、石の側へたどる）
        const upA = eLo & (freeLo << 8), upB = eHi & ((freeHi << 8) | (freeLo >>> 24));
        const downA = eLo & ((freeLo >>> 8) | (freeHi << 24)), downB = eHi & (freeHi >>> 8);
        const leftA = eLo & ((freeLo << 1) & NOT_LEFT), leftB = eHi & ((freeHi << 1) & NOT_LEFT);
        const rightA = eLo & ((freeLo >>> 1) & NOT_RIGHT), rightB = eHi & ((freeHi >>> 1) & NOT_RIGHT);
        const fromLo = lo[side] & ((upA << 8) | ((downA >>> 8) | (downB << 24)) | ((leftA << 1) & NOT_LEFT) | ((rightA >>> 1) & NOT_RIGHT));
        const fromHi = hi[side] & (((upB << 8) | (upA >>> 24)) | (downB >>> 8) | ((leftB << 1) & NOT_LEFT) | ((rightB >>> 1) & NOT_RIGHT));
        let k = 0;
        for (let half = 0; half < 2; half++) {
            for (let bits = half ? fromHi : fromLo; bits; bits &= bits - 1) {
                const bit = half * 32 + 31 - Math.clz32(bits & -bits);
                const from = (bit >> 3) * n + (bit & 7);
                for (let d = 0; d < 4; d++) {
                    const ray = rays[from * 4 + d];
                    for (let i = 0; i < ray.length; i += 3) {
                        const mid = ray[i];
                        const land = ray[i + 1];
                        if (!(((mid < 32 ? eLo : eHi) >>> mid) & 1) || !(((land < 32 ? freeLo : freeHi) >>> land) & 1)) break;
                        moves[k++] = (from << 7) | ray[i + 2];
                    }
                }
            }
        }
        return k;
    }

    function make(mv, side, ply) {
        const from = mv >> 7;
        const to = mv & 127;
        const a = ((from / n) | 0) * 8 + (from % n);
        const z = ((to / n) | 0) * 8 + (to % n);
        const step = z > a ? (z - a) % 8 === 0 ? 16 : 2 : (a - z) % 8 === 0 ? -16 : -2;
        let cl = 0;
        let ch = 0;
        const end = z + step / 2;
        for (let b = a + step / 2; b !== end; b += step) {
            if (b < 32) cl |= 1 << b;
            else ch |= 1 << b;
        }
        overLo[ply] = cl;
        overHi[ply] = ch;
        lo[3 - side] ^= cl;
        hi[3 - side] ^= ch;
        if (a < 32) lo[side] ^= 1 << a; else hi[side] ^= 1 << a;
        if (z < 32) lo[side] ^= 1 << z; else hi[side] ^= 1 << z;
    }

    function unmake(mv, side, ply) {
        const from = mv >> 7;
        const to = mv & 127;
        const a = ((from / n) | 0) * 8 + (from % n);
        const z = ((to / n) | 0) * 8 + (to % n);
        lo[3 - side] ^= overLo[ply];
        hi[3 - side] ^= overHi[ply];
        if (a < 32) lo[side] ^= 1 << a; else hi[side] ^= 1 << a;
        if (z < 32) lo[side] ^= 1 << z; else hi[side] ^= 1 << z;
    }

    // 手を、前に良かった手・飛ぶ数の順に並べる
    function order(moves, count, keys) {
        for (let i = 0; i < count; i++) keys[i] = hist[(moves[i] >> 7) * cells + (moves[i] & 127)];
        for (let i = 1; i < count; i++) {
            const mv = moves[i];
            const key = keys[i];
            let j = i - 1;
            while (j >= 0 && keys[j] < key) {
                moves[j + 1] = moves[j];
                keys[j + 1] = keys[j];
                j--;
            }
            moves[j + 1] = mv;
            keys[j + 1] = key;
        }
    }

    function search(side, depth, alpha, beta, ply) {
        nodes++;
        if (nodes > limit) { aborted = true; return 0; }
        // 読み切った先では、手を並べずに数だけ数える
        if (depth <= 0 || ply >= MAX_PLY) {
            const own = countMoves(side);
            // 動けない側の負け
            return own ? own - countMoves(3 - side) : -(WIN - ply);
        }
        const moves = moveBuf[ply];
        const count = generate(side, moves);
        // 動けない側の負け
        if (!count) return -(WIN - ply);
        order(moves, count, keyBuf[ply]);
        let best = -Infinity;
        for (let i = 0; i < count; i++) {
            const mv = moves[i];
            make(mv, side, ply);
            const score = -search(3 - side, depth - 1, -beta, -alpha, ply + 1);
            unmake(mv, side, ply);
            if (aborted) return 0;
            if (score > best) {
                best = score;
                if (score > alpha) alpha = score;
                if (alpha >= beta) {
                    hist[(mv >> 7) * cells + (mv & 127)] += depth * depth;
                    break;
                }
            }
        }
        return best;
    }

    /**
     * 根の手を、深さを 1 から増やしながら読む。節の数の上限を超えたら、最後まで読み切った深さの結果を返す
     * exact：すべての手を全幅で読み、手ごとの正確な点を出す（迷いを足す強さ用）。false なら、最善手以外の点は「それ以下」の目安
     */
    function analyze(side, { depth = 2, exact = true, nodeLimit = Infinity } = {}) {
        limit = nodeLimit;
        nodes = 0;
        aborted = false;
        const buf = new Int32Array(160);
        const count = generate(side, buf);
        let rootMoves = Array.from(buf.subarray(0, count));
        let scored = rootMoves.map(mv => ({ mv, score: 0 }));
        let reached = 0;
        for (let d = 1; d <= Math.max(1, depth); d++) {
            const result = [];
            let alpha = -Infinity;
            let ok = true;
            for (const mv of rootMoves) {
                make(mv, side, 0);
                const score = -search(3 - side, d - 1, -Infinity, exact ? Infinity : -alpha, 1);
                unmake(mv, side, 0);
                if (aborted) { ok = false; break; }
                result.push({ mv, score });
                if (!exact && score > alpha) alpha = score;
            }
            if (!ok) break;
            scored = result;
            reached = d;
            rootMoves = [...result].sort((a, b) => b.score - a.score).map(x => x.mv);
            if (result.some(x => x.score >= WIN - MAX_PLY) && !exact) break;
        }
        return { scored: scored.map(x => ({ from: x.mv >> 7, to: x.mv & 127, score: x.score })), depth: reached, nodes };
    }

    return { analyze, countMoves };
}

/**
 * 局面を読む。
 *   board：盤（配列）／n：盤の一辺／side：手番の陣営（1・2）
 *   depth：読む深さ（0 は読まず、手を並べるだけ）／exact：上を参照／nodeLimit：節の数の上限
 * 戻り値：{ scored: [{ from, to, score }], depth, nodes }（score は手番の側から見た点）
 * 動けないとき（負け）は scored が空
 */
export function analyze(board, n, side, { depth = 2, exact = true, nodeLimit = Infinity } = {}) {
    const searcher = createSearcher(toBoard(board), n);
    return searcher.analyze(side, { depth, exact, nodeLimit });
}

// 手番の側が動ける手の数
export function mobility(board, n, side) {
    return createSearcher(toBoard(board), n).countMoves(side);
}
