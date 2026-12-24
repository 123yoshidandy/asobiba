/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(36)（0 空き／1 先手／2 後手。マスの番号は rules.js と同じ）。陣営は 1 先手／2 後手。
 * 手は from*64+to の整数。駒を動かす・戻すを1手ずつ行う（取った駒は戻すときに復元する）。ルールは rules.js と同じ
 * ループに沿って取る動きは、ループごとに24個の位置を順にたどって調べる（LOOPS・LOOP_SLOTS を rules.js から使う）
 *
 * 評価（手番の側から見て出す。大きいほど有利）：駒の数の差が大きな割合を占め、そのほか
 * - 取れる手の数の差（ねらいの数）／ループに載っている駒（動ける駒）の数の差／相手の陣へ進んだ駒
 * 勝ち：相手の駒がなくなったら勝ち。動かせる駒がなければ負け
 *
 * 探索：アルファベータ法。駒を取る手・前に良かった手を先に読む。深さを1から増やす反復深化。
 * 葉では、取る手だけをさらに少し読む（静止探索）。読む量は深さと節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { N, CELLS, LOOPS, LOOP_SLOTS, LOOP_LEN } from './rules.js';

export const WIN = 100000;
const SEARCH_PLY = 64;
const QUIET_DEPTH = 6;

export const toBoard = (board) => Int8Array.from(board);
export const encode = (from, to) => (from << 6) | to;
export const fromOf = (mv) => mv >> 6;
export const toOf = (mv) => mv & 63;

const DELTAS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];

// 隣り合う8マス
const NEIGH = (() => {
    const list = [];
    for (let sq = 0; sq < CELLS; sq++) {
        const r0 = Math.floor(sq / N);
        const c0 = sq % N;
        const n = [];
        for (const [dr, dc] of DELTAS) {
            const r = r0 + dr;
            const c = c0 + dc;
            if (r >= 0 && r < N && c >= 0 && c < N) n.push(r * N + c);
        }
        list.push(Int8Array.from(n));
    }
    return list;
})();

// 輪の上の位置：SLOT_LOOP[sq*2+i]（輪の番号）・SLOT_IDX[sq*2+i]（位置）。無ければ SLOT_COUNT[sq] までしか使わない
const SLOT_COUNT = new Int8Array(CELLS);
const SLOT_LOOP = new Int8Array(CELLS * 4);
const SLOT_IDX = new Int8Array(CELLS * 4);
LOOP_SLOTS.forEach((slots, sq) => {
    SLOT_COUNT[sq] = slots.length;
    slots.forEach((s, i) => { SLOT_LOOP[sq * 4 + i] = s.loop; SLOT_IDX[sq * 4 + i] = s.index; });
});
const LOOP_CELLS = LOOPS.map(cells => Int8Array.from(cells));

// 相手の陣へ進んだ度合い（先手は上へ、後手は下へ。0〜5）
const ADVANCE = [null, Int8Array.from({ length: CELLS }, (_, sq) => N - 1 - Math.floor(sq / N)), Int8Array.from({ length: CELLS }, (_, sq) => Math.floor(sq / N))];

/**
 * 読みの本体を作る。board はこの中で書き換えるので、呼び出し側のものを渡さない
 */
function createSearcher(board) {
    const cnt = [0, 0, 0];
    for (let i = 0; i < CELLS; i++) if (board[i]) cnt[board[i]]++;
    const hist = new Int32Array(CELLS * CELLS);
    const moveBuf = Array.from({ length: SEARCH_PLY + QUIET_DEPTH + 4 }, () => new Int32Array(160));
    const keyBuf = Array.from({ length: SEARCH_PLY + QUIET_DEPTH + 4 }, () => new Int32Array(160));
    const capBuf = new Int8Array(SEARCH_PLY + QUIET_DEPTH + 4);   // その深さの手で取った駒の陣営（0 は取っていない）
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;

    // 駒 from が取れるマスを out に足す。足した数を返す（重複は呼び出し側で許す：同じ取りが2つの輪から見えることがある）
    function captures(side, from, out, keys, n, ply) {
        const slotN = SLOT_COUNT[from];
        for (let i = 0; i < slotN; i++) {
            const cells = LOOP_CELLS[SLOT_LOOP[from * 4 + i]];
            const base = SLOT_IDX[from * 4 + i];
            for (let dir = 1; dir >= -1; dir -= 2) {
                let idx = base;
                let arc = false;             // 隅の円弧を通ったか（通る前に当たった駒は取れない）
                for (let step = 1; step < LOOP_LEN; step++) {
                    idx += dir;
                    if (idx >= LOOP_LEN) idx = 0;
                    else if (idx < 0) idx = LOOP_LEN - 1;
                    if (idx % N === (dir > 0 ? 0 : N - 1)) arc = true;
                    const sq = cells[idx];
                    if (sq === from) continue;
                    const v = board[sq];
                    if (!v) continue;
                    if (v !== side && arc) {
                        const mv = (from << 6) | sq;
                        let dup = false;
                        for (let k = n - 1; k >= 0 && k >= n - 6; k--) if (out[k] === mv) { dup = true; break; }
                        if (!dup) {
                            out[n] = mv;
                            keys[n] = 1000000 + hist[from * CELLS + sq];
                            n++;
                        }
                    }
                    break;
                }
            }
        }
        return n;
    }

    // side の手を生成し、取る手・前に良かった手の順に並べる。数を返す。onlyCaptures なら取る手だけ
    function generate(side, ply, onlyCaptures) {
        const moves = moveBuf[ply];
        const keys = keyBuf[ply];
        let n = 0;
        for (let from = 0; from < CELLS; from++) {
            if (board[from] !== side) continue;
            n = captures(side, from, moves, keys, n, ply);
            if (onlyCaptures) continue;
            const nb = NEIGH[from];
            for (let i = 0; i < nb.length; i++) {
                const to = nb[i];
                if (board[to]) continue;
                moves[n] = (from << 6) | to;
                keys[n] = hist[from * CELLS + to] + ADVANCE[side][to] - ADVANCE[side][from];
                n++;
            }
        }
        for (let i = 1; i < n; i++) {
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
        return n;
    }

    function make(mv, side, ply) {
        const from = mv >> 6;
        const to = mv & 63;
        const v = board[to];
        capBuf[ply] = v;
        board[to] = side;
        board[from] = 0;
        if (v) cnt[v]--;
    }

    function unmake(mv, side, ply) {
        const from = mv >> 6;
        const to = mv & 63;
        const v = capBuf[ply];
        board[from] = side;
        board[to] = v;
        if (v) cnt[v]++;
    }

    // 取れる手の数（重複を含む目安）
    const scratch = new Int32Array(160);
    const scratchKeys = new Int32Array(160);
    function threats(side) {
        let n = 0;
        for (let from = 0; from < CELLS; from++) {
            if (board[from] === side) n = captures(side, from, scratch, scratchKeys, n, 0);
        }
        return n;
    }

    // side から見た点
    function score(side) {
        const other = 3 - side;
        let act = 0;
        for (let sq = 0; sq < CELLS; sq++) {
            const v = board[sq];
            if (!v) continue;
            const a = (SLOT_COUNT[sq] ? 2 : 0) + ADVANCE[v][sq] * 0.5;
            if (v === side) act += a; else act -= a;
        }
        const material = (cnt[side] - cnt[other]) * 100;
        const pressure = (threats(side) - threats(other)) * 6;
        return Math.round(material + pressure + act);
    }

    // 静止探索：取る手だけを、少しだけ読む
    function quiet(side, depth, alpha, beta, ply) {
        nodes++;
        if (nodes > limit) { aborted = true; return 0; }
        const stand = score(side);
        if (depth <= 0 || ply >= SEARCH_PLY + QUIET_DEPTH) return stand;
        if (stand >= beta) return stand;
        if (stand > alpha) alpha = stand;
        const n = generate(side, ply, true);
        const moves = moveBuf[ply];
        let best = stand;
        for (let i = 0; i < n; i++) {
            const mv = moves[i];
            make(mv, side, ply);
            let value;
            if (cnt[3 - side] === 0) value = WIN - ply;
            else value = -quiet(3 - side, depth - 1, -beta, -alpha, ply + 1);
            unmake(mv, side, ply);
            if (aborted) return 0;
            if (value > best) {
                best = value;
                if (value > alpha) alpha = value;
                if (alpha >= beta) break;
            }
        }
        return best;
    }

    function search(side, depth, alpha, beta, ply) {
        nodes++;
        if (nodes > limit) { aborted = true; return 0; }
        if (depth <= 0 || ply >= SEARCH_PLY - 2) return quiet(side, QUIET_DEPTH, alpha, beta, ply);
        const n = generate(side, ply, false);
        if (!n) return -(WIN - ply);
        const moves = moveBuf[ply];
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const mv = moves[i];
            make(mv, side, ply);
            let value;
            if (cnt[3 - side] === 0) value = WIN - ply;
            else value = -search(3 - side, depth - 1, -beta, -alpha, ply + 1);
            const wasCapture = capBuf[ply] !== 0;
            unmake(mv, side, ply);
            if (aborted) return 0;
            if (value > best) {
                best = value;
                if (value > alpha) alpha = value;
                if (alpha >= beta) {
                    if (!wasCapture) hist[(mv >> 6) * CELLS + (mv & 63)] += depth * depth;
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
        const n0 = generate(side, 0, false);
        let rootMoves = Array.from(moveBuf[0].subarray(0, n0));
        let scored = rootMoves.map(mv => ({ mv, score: 0 }));
        let reached = 0;
        for (let d = 1; d <= Math.max(1, depth); d++) {
            const result = [];
            let alpha = -Infinity;
            let ok = true;
            for (const mv of rootMoves) {
                make(mv, side, 0);
                let value;
                if (cnt[3 - side] === 0) value = WIN;
                else value = -search(3 - side, d - 1, -Infinity, exact ? Infinity : -alpha, 1);
                unmake(mv, side, 0);
                if (aborted) { ok = false; break; }
                result.push({ mv, score: value });
                if (!exact && value > alpha) alpha = value;
            }
            if (!ok) break;
            scored = result;
            reached = d;
            rootMoves = [...result].sort((a, b) => b.score - a.score).map(x => x.mv);
            if (result.some(x => x.score >= WIN - SEARCH_PLY) && !exact) break;
        }
        return { scored: scored.map(x => ({ from: x.mv >> 6, to: x.mv & 63, score: x.score })), depth: reached, nodes };
    }

    // 読まずに、手を並べる（点は、その手で勝てれば WIN、それ以外は 0）
    function listMoves(side) {
        const n = generate(side, 0, false);
        const moves = Array.from(moveBuf[0].subarray(0, n));
        return moves.map(mv => {
            const win = board[mv & 63] && cnt[3 - side] === 1;
            return { from: mv >> 6, to: mv & 63, score: win ? WIN : 0 };
        });
    }

    return { analyze, listMoves };
}

/**
 * 局面を読む。
 *   board：盤（配列）／side：手番の陣営（1・2）
 *   depth：読む深さ（0 は読まず、手を並べるだけ）／exact：上を参照／nodeLimit：節の数の上限
 * 戻り値：{ scored: [{ from, to, score }], depth, nodes }（score は手番の側から見た点）
 */
export function analyze(board, side, { depth = 2, exact = true, nodeLimit = Infinity } = {}) {
    const searcher = createSearcher(toBoard(board));
    if (depth <= 0) return { scored: searcher.listMoves(side), depth: 0, nodes: 0 };
    return searcher.analyze(side, { depth, exact, nodeLimit });
}
