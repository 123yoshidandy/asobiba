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

export const toBoard = (board) => Int8Array.from(board);
export const fromOf = (mv) => mv >> 7;
export const toOf = (mv) => mv & 127;

function createSearcher(board, n) {
    const cells = n * n;
    // 手の置き場（読む深さごと）
    const moveBuf = Array.from({ length: MAX_PLY + 2 }, () => new Int32Array(160));
    const overBuf = Array.from({ length: MAX_PLY + 2 }, () => new Int8Array(8));
    const overLen = new Uint8Array(MAX_PLY + 2);
    const hist = new Int32Array(cells * cells);
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;

    // side の手を moves に書いて、数を返す
    function generate(side, moves) {
        const enemy = 3 - side;
        let k = 0;
        for (let from = 0; from < cells; from++) {
            if (board[from] !== side) continue;
            const r0 = (from / n) | 0;
            const c0 = from % n;
            for (let d = 0; d < 4; d++) {
                const dr = DELTAS[d][0];
                const dc = DELTAS[d][1];
                for (let j = 1; ; j++) {
                    const mr = r0 + dr * (2 * j - 1);
                    const mc = c0 + dc * (2 * j - 1);
                    const lr = r0 + dr * 2 * j;
                    const lc = c0 + dc * 2 * j;
                    if (lr < 0 || lr >= n || lc < 0 || lc >= n) break;
                    if (board[mr * n + mc] !== enemy || board[lr * n + lc] !== 0) break;
                    moves[k++] = (from << 7) | (lr * n + lc);
                }
            }
        }
        return k;
    }

    const counter = new Int32Array(160);
    const countMoves = (side) => generate(side, counter);

    function make(mv, side, ply) {
        const from = mv >> 7;
        const to = mv & 127;
        const buf = overBuf[ply];
        const step = to > from ? (to - from) % n === 0 ? 2 * n : 2 : (from - to) % n === 0 ? -2 * n : -2;
        let k = 0;
        const end = to + step / 2;
        for (let sq = from + step / 2; sq !== end; sq += step) {
            buf[k++] = sq;
            board[sq] = 0;
        }
        overLen[ply] = k;
        board[to] = side;
        board[from] = 0;
    }

    function unmake(mv, side, ply) {
        const from = mv >> 7;
        const to = mv & 127;
        const buf = overBuf[ply];
        const enemy = 3 - side;
        board[from] = side;
        board[to] = 0;
        for (let i = 0; i < overLen[ply]; i++) board[buf[i]] = enemy;
    }

    function evaluate(side) {
        return countMoves(side) - countMoves(3 - side);
    }

    // 手を、前に良かった手・飛ぶ数の順に並べる
    function order(moves, count) {
        const keys = new Array(count);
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
        const moves = moveBuf[ply];
        const count = generate(side, moves);
        // 動けない側の負け
        if (!count) return -(WIN - ply);
        if (depth <= 0 || ply >= MAX_PLY) return evaluate(side);
        order(moves, count);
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
