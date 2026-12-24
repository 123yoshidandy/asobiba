/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(64)（0 空き／1 黒の駒／2 白の駒／3 黒の王／4 白の王。マスの番号は rules.js と同じ）。陣営は 1 黒／2 白。ルールは rules.js と同じ
 * （取る義務・最多で取る・連続ジャンプは最後まで・取った駒は飛び越えた直後に取り除く・王は続けて取るとき真後ろへ折り返せない・最奥の段で王に成る）
 * 手は、1手（連続ジャンプを含む）ごとに [始め, 終わり, 取った数, 成るか, 取ったマス（王なら +64）…] を並べた表に書く（動かす・戻すを1手ずつ行う）
 *
 * 評価（手番の側から見て出す。大きいほど有利）：駒の数と、駒が前へ進んだ度合い（成る一歩手前ほど高い）、王の価値、王の位置（真ん中ほど良い）
 * 探索：アルファベータ法（ネガマックス）。読みの端で取る義務の手が残っていれば、取りが終わるまで読みを延ばす（取る義務は強制なので、手が絞られる）。
 * 動けない側が負け。読む量は深さと節の数の上限で決まり、時間は使わない
 */

import { N, CELLS } from './rules.js';

export const WIN = 100000;
export const PIECE = 100;           // 駒1つの点
export const KING = 320;            // 王1つの点（駒より、ずっと強い）
const MAX_PLY = 90;
const OVER = 4;                     // 取ったマスの欄の始め
const STRIDE = OVER + 16;           // 1手の欄の長さ（始め・終わり・数・成るか・取ったマス（最大16））
const MAX_MOVES = 300;
const KING_FLAG = 64;
const ORTHO = [-1, 0, 0, -1, 1, 0, 0, 1];

export const toBoard = (board) => Int8Array.from(board);

function createSearcher(board) {
    const moveBuf = Array.from({ length: MAX_PLY + 4 }, () => new Int8Array(MAX_MOVES * STRIDE));
    const hist = new Int32Array(CELLS * CELLS);
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;

    // generate の作業用（再帰で使うので、1回ごとに作らない）。取った駒は、たどる間だけ board から取り除き、戻るときに置き直す
    const over = new Int8Array(16);
    let gSide = 0;
    let gFrom = 0;
    let gKing = false;
    let gFwd = 0;
    let gCount = 0;
    let gMost = 0;
    let gMoves = null;
    const isEnemy = (v) => v !== 0 && ((v - 1) & 1) + 1 !== gSide;

    function record(cur, k) {
        if (k < gMost) return;
        if (k > gMost) { gMost = k; gCount = 0; }
        if (gCount >= MAX_MOVES) return;
        const o = gCount * STRIDE;
        gMoves[o] = gFrom;
        gMoves[o + 1] = cur;
        gMoves[o + 2] = k;
        gMoves[o + 3] = !gKing && ((cur / N) | 0) === (gSide === 1 ? 0 : N - 1) ? 1 : 0;
        for (let i = 0; i < k; i++) gMoves[o + OVER + i] = over[i];
        gCount++;
    }

    // lastR・lastC：直前に飛んだ向き（はじめは 0）
    function walk(cur, k, lastR, lastC) {
        let jumped = false;
        const r0 = (cur / N) | 0;
        const c0 = cur % N;
        // 駒は前と左右、王は4方向
        for (let d = 0; d < 4; d++) {
            let dr = ORTHO[d * 2];
            let dc = ORTHO[d * 2 + 1];
            if (!gKing) {
                // 駒の向き：0 上・1 左・2 下・3 右のうち、後ろ（前の逆）は除く
                if (dr === -gFwd) continue;
            }
            // 直前の向きの真後ろへは折り返せない
            if (k > 0 && dr === -lastR && dc === -lastC) continue;
            let r = r0 + dr;
            let c = c0 + dc;
            if (gKing) {
                while (r >= 0 && r < N && c >= 0 && c < N && board[r * N + c] === 0) { r += dr; c += dc; }
            }
            if (r < 0 || r >= N || c < 0 || c >= N) continue;
            const mid = r * N + c;
            const piece = board[mid];
            if (!isEnemy(piece)) continue;
            let lr = r + dr;
            let lc = c + dc;
            while (lr >= 0 && lr < N && lc >= 0 && lc < N && board[lr * N + lc] === 0) {
                jumped = true;
                board[mid] = 0;
                over[k] = mid | (piece > 2 ? KING_FLAG : 0);
                walk(lr * N + lc, k + 1, dr, dc);
                board[mid] = piece;
                if (!gKing) break;
                lr += dr;
                lc += dc;
            }
        }
        if (!jumped && k > 0) record(cur, k);
    }

    // side の手を moves に書いて、手の数を返す（取れるなら、いちばん多く取る手だけ。取りの手は moves[o+2] > 0）
    function generate(side, moves) {
        gSide = side;
        gCount = 0;
        gMost = 0;
        gMoves = moves;
        gFwd = side === 1 ? -1 : 1;
        for (let from = 0; from < CELLS; from++) {
            const p = board[from];
            if (!p || ((p - 1) & 1) + 1 !== side) continue;
            gFrom = from;
            gKing = p > 2;
            board[from] = 0;
            walk(from, 0, 0, 0);
            board[from] = p;
        }
        let count = gCount;
        if (count) return count;
        const last = side === 1 ? 0 : N - 1;
        for (let from = 0; from < CELLS; from++) {
            const p = board[from];
            if (!p || ((p - 1) & 1) + 1 !== side) continue;
            const king = p > 2;
            const r0 = (from / N) | 0;
            const c0 = from % N;
            for (let d = 0; d < 4; d++) {
                const dr = ORTHO[d * 2];
                const dc = ORTHO[d * 2 + 1];
                if (!king && dr === -gFwd) continue;
                let r = r0 + dr;
                let c = c0 + dc;
                while (r >= 0 && r < N && c >= 0 && c < N && board[r * N + c] === 0 && count < MAX_MOVES) {
                    const o = count * STRIDE;
                    moves[o] = from;
                    moves[o + 1] = r * N + c;
                    moves[o + 2] = 0;
                    moves[o + 3] = !king && r === last ? 1 : 0;
                    count++;
                    if (!king) break;
                    r += dr;
                    c += dc;
                }
            }
        }
        return count;
    }

    function make(moves, o) {
        const from = moves[o];
        const to = moves[o + 1];
        const k = moves[o + 2];
        const p = board[from];
        board[from] = 0;
        for (let i = 0; i < k; i++) board[moves[o + OVER + i] & 63] = 0;
        board[to] = moves[o + 3] ? p + 2 : p;
    }

    function unmake(moves, o) {
        const from = moves[o];
        const to = moves[o + 1];
        const k = moves[o + 2];
        const p = board[to];
        board[to] = 0;
        board[from] = moves[o + 3] ? p - 2 : p;
        const enemy = 3 - (((p - 1) & 1) + 1);
        for (let i = 0; i < k; i++) {
            const v = moves[o + OVER + i];
            board[v & 63] = v & KING_FLAG ? enemy + 2 : enemy;
        }
    }

    // 駒の数と、前へ進んだ度合い（最奥に近いほど高い）、王の価値と位置
    function evaluate(side) {
        let score = 0;
        let mine = 0;
        let theirs = 0;
        for (let sq = 0; sq < CELLS; sq++) {
            const p = board[sq];
            if (!p) continue;
            const owner = ((p - 1) & 1) + 1;
            const r = (sq / N) | 0;
            const c = sq % N;
            let v;
            if (p > 2) {
                // 王：真ん中にいるほど良い
                const centre = 3 - Math.max(Math.abs(r - 3.5), Math.abs(c - 3.5)) + 0.5;
                v = KING + centre * 4;
            } else {
                const advance = owner === 1 ? N - 1 - r : r;     // 0（自陣の端）〜 7（最奥）
                v = PIECE + advance * advance * 1.2 + (advance === 0 ? 3 : 0);
                // 最奥の一歩手前の駒は、成る見込みが高い
                if (advance >= 6) v += 20;
            }
            if (owner === side) { score += v; mine++; } else { score -= v; theirs++; }
        }
        // 駒が少なくなるほど、数の差を重くする（優位な側が交換で詰められるように）
        const total = mine + theirs;
        if (total < 12) score += (mine - theirs) * (12 - total) * 6;
        return score;
    }

    // 手を、前に良かった手・取る数の順に並べる（o の欄ごとに入れ替える）
    function order(moves, count) {
        const keys = new Array(count);
        for (let i = 0; i < count; i++) {
            const o = i * STRIDE;
            keys[i] = hist[moves[o] * CELLS + moves[o + 1]] + moves[o + 2] * 1000 + moves[o + 3] * 500;
        }
        const tmp = new Int8Array(STRIDE);
        for (let i = 1; i < count; i++) {
            const key = keys[i];
            tmp.set(moves.subarray(i * STRIDE, i * STRIDE + STRIDE));
            let j = i - 1;
            while (j >= 0 && keys[j] < key) {
                moves.copyWithin((j + 1) * STRIDE, j * STRIDE, j * STRIDE + STRIDE);
                keys[j + 1] = keys[j];
                j--;
            }
            moves.set(tmp, (j + 1) * STRIDE);
            keys[j + 1] = key;
        }
    }

    function search(side, depth, alpha, beta, ply) {
        nodes++;
        if (nodes > limit) { aborted = true; return 0; }
        const moves = moveBuf[ply];
        const count = generate(side, moves);
        // 動けない（駒がない）側の負け
        if (!count) return -(WIN - ply);
        // 読みの端：取る義務の手が残っていなければ評価する。残っていれば、取りが終わるまで読む
        if ((depth <= 0 && moves[2] === 0) || ply >= MAX_PLY) return evaluate(side);
        order(moves, count);
        let best = -Infinity;
        for (let i = 0; i < count; i++) {
            const o = i * STRIDE;
            make(moves, o);
            const score = -search(3 - side, depth - 1, -beta, -alpha, ply + 1);
            unmake(moves, o);
            if (aborted) return 0;
            if (score > best) {
                best = score;
                if (score > alpha) alpha = score;
                if (alpha >= beta) {
                    hist[moves[o] * CELLS + moves[o + 1]] += Math.max(1, depth) * Math.max(1, depth);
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
        const buf = new Int8Array(MAX_MOVES * STRIDE);
        const count = generate(side, buf);
        let rootMoves = [];
        for (let i = 0; i < count; i++) rootMoves.push(Array.from(buf.subarray(i * STRIDE, i * STRIDE + STRIDE)));
        let scored = rootMoves.map(m => ({ m, score: 0 }));
        let reached = 0;
        const rootBuf = new Int8Array(STRIDE);
        for (let d = 1; d <= Math.max(1, depth); d++) {
            const result = [];
            let alpha = -Infinity;
            let ok = true;
            for (const m of rootMoves) {
                rootBuf.set(m);
                make(rootBuf, 0);
                const score = -search(3 - side, d - 1, -Infinity, exact ? Infinity : -alpha, 1);
                unmake(rootBuf, 0);
                if (aborted) { ok = false; break; }
                result.push({ m, score });
                if (!exact && score > alpha) alpha = score;
            }
            if (!ok) break;
            scored = result;
            reached = d;
            rootMoves = [...result].sort((a, b) => b.score - a.score).map(x => x.m);
            if (result.some(x => x.score >= WIN - MAX_PLY) && !exact) break;
        }
        return {
            scored: scored.map(({ m, score }) => ({ from: m[0], to: m[1], over: Array.from(m.slice(OVER, OVER + m[2]), v => v & 63), score })),
            depth: reached,
            nodes
        };
    }

    return { analyze, generate };
}

/**
 * 局面を読む。
 *   board：盤（配列）／side：手番の陣営（1・2）
 *   depth：読む深さ（手の数。取りの続きは数えない）／exact：上を参照／nodeLimit：節の数の上限
 * 戻り値：{ scored: [{ from, to, over, score }], depth, nodes }（score は手番の側から見た点）
 * 動けないとき（負け）は scored が空
 */
export function analyze(board, side, { depth = 2, exact = true, nodeLimit = Infinity } = {}) {
    return createSearcher(toBoard(board)).analyze(side, { depth, exact, nodeLimit });
}
