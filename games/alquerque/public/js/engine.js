/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(25)（0 空き／1 黒／2 白。点の番号は rules.js と同じ）。陣営は 1 黒／2 白。ルールは rules.js と同じ（取る義務・連続ジャンプは最後まで）
 * 手は、1手（連続ジャンプを含む）ごとに [始め, 終わり, 取った数, 取った点…] を並べた表に書く（動かす・戻すを1手ずつ行う）
 *
 * 評価（手番の側から見て出す。大きいほど有利）：駒の数の差を主に、端の駒（飛び越されにくい）と斜めの線のある点の駒を少し足す
 * 探索：アルファベータ法（ネガマックス）。読みの端で取る義務の手が残っていれば、取りが終わるまで読みを延ばす（取る義務は強制なので、手が絞られる）。
 * 動けない側が負け。読む量は深さと節の数の上限で決まり、時間は使わない
 */

import { STEP_TO, JUMP_TABLE, CELLS, N } from './rules.js';

export const WIN = 100000;
export const PIECE = 100;           // 駒1つの点
const MAX_PLY = 90;
const STRIDE = 16;                  // 1手の欄の長さ（始め・終わり・数・取った点（最大12））
const MAX_MOVES = 256;

const EDGE = Array.from({ length: CELLS }, (_, sq) => {
    const r = Math.floor(sq / N);
    const c = sq % N;
    return r === 0 || r === N - 1 || c === 0 || c === N - 1;
});
const EVEN = Array.from({ length: CELLS }, (_, sq) => (Math.floor(sq / N) + (sq % N)) % 2 === 0);

export const toBoard = (board) => Int8Array.from(board);

function createSearcher(board) {
    const moveBuf = Array.from({ length: MAX_PLY + 4 }, () => new Int8Array(MAX_MOVES * STRIDE));
    const hist = new Int32Array(CELLS * CELLS);
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;

    // generate の作業用（再帰で使うので、1回ごとに作らない）
    const over = new Int8Array(12);
    let gEnemy = 0;
    let gCount = 0;
    let gMoves = null;
    function walk(from, cur, k) {
        let jumped = false;
        for (const [mid, land] of JUMP_TABLE[cur]) {
            if (board[mid] !== gEnemy || board[land] !== 0) continue;
            jumped = true;
            board[mid] = 0;
            over[k] = mid;
            walk(from, land, k + 1);
            board[mid] = gEnemy;
        }
        if (!jumped && k > 0 && gCount < MAX_MOVES) {
            const o = gCount * STRIDE;
            gMoves[o] = from;
            gMoves[o + 1] = cur;
            gMoves[o + 2] = k;
            for (let i = 0; i < k; i++) gMoves[o + 3 + i] = over[i];
            gCount++;
        }
    }

    // side の手を moves に書いて、手の数を返す（取れるなら取りだけ。取りの手は moves[o+2] > 0）
    function generate(side, moves) {
        gEnemy = 3 - side;
        gCount = 0;
        gMoves = moves;
        for (let from = 0; from < CELLS; from++) {
            if (board[from] !== side) continue;
            board[from] = 0;
            walk(from, from, 0);
            board[from] = side;
        }
        let count = gCount;
        if (count) return count;
        for (let from = 0; from < CELLS; from++) {
            if (board[from] !== side) continue;
            for (const to of STEP_TO[from]) {
                if (board[to] !== 0 || count >= MAX_MOVES) continue;
                const o = count * STRIDE;
                moves[o] = from;
                moves[o + 1] = to;
                moves[o + 2] = 0;
                count++;
            }
        }
        return count;
    }

    function make(moves, o, side) {
        const from = moves[o];
        const to = moves[o + 1];
        const k = moves[o + 2];
        board[from] = 0;
        board[to] = side;
        for (let i = 0; i < k; i++) board[moves[o + 3 + i]] = 0;
    }

    function unmake(moves, o, side) {
        const from = moves[o];
        const to = moves[o + 1];
        const k = moves[o + 2];
        board[to] = 0;
        board[from] = side;
        for (let i = 0; i < k; i++) board[moves[o + 3 + i]] = 3 - side;
    }

    const mineAt = new Int8Array(CELLS);
    const theirsAt = new Int8Array(CELLS);

    // 駒の数の差は、盤が空くほど重くする（駒が少ないほど、1つの差が決め手になる。有利なら、1つずつ交換して詰める）
    // 有利な側は、相手の駒に近づく（追いつめる）ほど、不利な側は離れるほど、少し点が上がる
    function evaluate(side) {
        let nm = 0;
        let nt = 0;
        let pos = 0;
        for (let sq = 0; sq < CELLS; sq++) {
            const p = board[sq];
            if (!p) continue;
            const v = (EDGE[sq] ? 4 : 0) + (EVEN[sq] ? 2 : 0);
            if (p === side) { mineAt[nm++] = sq; pos += v; } else { theirsAt[nt++] = sq; pos -= v; }
        }
        let score = (nm - nt) * PIECE * (1 + (24 - nm - nt) / 10) + pos;
        if (nm && nt && nm !== nt) {
            // 少ない側の駒それぞれから、いちばん近い相手の駒までの距離の和
            const few = nm < nt ? mineAt : theirsAt;
            const many = nm < nt ? theirsAt : mineAt;
            let sum = 0;
            for (let i = 0; i < Math.min(nm, nt); i++) {
                let best = 9;
                const r1 = (few[i] / N) | 0;
                const c1 = few[i] % N;
                for (let j = 0; j < Math.max(nm, nt); j++) {
                    const d = Math.max(Math.abs(r1 - ((many[j] / N) | 0)), Math.abs(c1 - many[j] % N));
                    if (d < best) best = d;
                }
                sum += best;
            }
            // 多い側から見て、近いほど良い
            score += (nm > nt ? -1 : 1) * sum * 3;
        }
        return score;
    }

    // 手を、前に良かった手・取る数の順に並べる（o の欄ごとに入れ替える）
    function order(moves, count) {
        const keys = new Array(count);
        for (let i = 0; i < count; i++) {
            const o = i * STRIDE;
            keys[i] = hist[moves[o] * CELLS + moves[o + 1]] + moves[o + 2] * 1000;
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
            make(moves, o, side);
            const score = -search(3 - side, depth - 1, -beta, -alpha, ply + 1);
            unmake(moves, o, side);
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
                make(rootBuf, 0, side);
                const score = -search(3 - side, d - 1, -Infinity, exact ? Infinity : -alpha, 1);
                unmake(rootBuf, 0, side);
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
            scored: scored.map(({ m, score }) => ({ from: m[0], to: m[1], over: Array.from(m.slice(3, 3 + m[2])), score })),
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
