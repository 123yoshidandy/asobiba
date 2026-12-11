/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(63)（rules.js と同じ駒の数）。陣営は 1 先手／2 後手。手は from*64+to の整数
 * 駒を動かす・戻すを1手ずつ行う（取った駒は戻すときに復元する）。手の生成と取れるかの判定は rules.js と同じものを使う
 *
 * 評価（手番の側から見て出す。大きいほど有利）
 * - 残った駒の価値の差（ライオン・トラが大きい。ネズミは、相手のゾウがいる間は少し大きく）
 * - 相手の巣への近さ（ネズミ以外。近いほど加点）と、相手の駒が自分の巣へ近いほど減点
 * - 相手の罠の上にいる駒は弱いので、減点
 *
 * 探索：アルファベータ法（ネガマックス）。深さ0で、駒を取る手と巣へ入る手だけをさらに読む（静止探索）。
 * 取る手を先に、次に、前に良かった手を先に読む。読む量は深さと節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { CELLS, DEN, TRAP_OWNER, rowOf, colOf, generateMoves, pieceSide, pieceType, RAT, ELEPHANT } from './rules.js';

export const WIN = 100000;
const QUIET_PLIES = 6;        // 静止探索で読む最大の手数
const MAX_PLY = 64;

export const toBoard = (board) => Int8Array.from(board);
export const encode = (from, to) => (from << 6) | to;
export const fromOf = (mv) => mv >> 6;
export const toOf = (mv) => mv & 63;

//                  空き  ネズミ ネコ オオカミ イヌ ヒョウ トラ ライオン ゾウ
const VALUE = [0, 190, 110, 150, 200, 300, 460, 500, 400];

// 各マスから、相手の巣（side 1 は上の巣、side 2 は下の巣）までの距離
const DIST = { 1: new Int8Array(CELLS), 2: new Int8Array(CELLS) };
for (const side of [1, 2]) {
    const den = DEN[3 - side];
    for (let sq = 0; sq < CELLS; sq++) DIST[side][sq] = Math.abs(rowOf(sq) - rowOf(den)) + Math.abs(colOf(sq) - colOf(den));
}

/**
 * 読みの本体を作る。board はこの中で書き換えるので、呼び出し側のものを渡さない
 */
function createSearcher(board) {
    const cnt = [0, 0, 0];
    for (let i = 0; i < CELLS; i++) if (board[i]) cnt[pieceSide(board[i])]++;
    const hist = new Int32Array(CELLS * 64);
    const moveBuf = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(256));
    const keyBuf = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(256));
    const rawBuf = new Int32Array(256);
    const takenBuf = new Int8Array(MAX_PLY + 1);
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;

    // side の手を、取る駒の価値・前に良かった手の順に並べる。取る手と巣へ入る手だけ（capturesOnly）にもできる。数を返す
    function generate(side, ply, capturesOnly) {
        const moves = moveBuf[ply];
        const keys = keyBuf[ply];
        const total = generateMoves(board, side, rawBuf);
        const goal = DEN[3 - side];
        let n = 0;
        for (let i = 0; i < total; i++) {
            const mv = rawBuf[i];
            const to = mv & 63;
            const target = board[to];
            if (capturesOnly && !target && to !== goal) continue;
            const from = mv >> 6;
            let key = hist[mv];
            if (to === goal) key += 9000000;
            else if (target) key += 1000000 + VALUE[pieceType(target)] * 10 - VALUE[pieceType(board[from])];
            moves[n] = mv;
            keys[n] = key;
            n++;
        }
        // 挿入ソート（キーの大きい順）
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
        const taken = board[to];
        takenBuf[ply] = taken;
        board[to] = board[from];
        board[from] = 0;
        if (taken) cnt[3 - side]--;
    }

    function unmake(mv, side, ply) {
        const from = mv >> 6;
        const to = mv & 63;
        const taken = takenBuf[ply];
        board[from] = board[to];
        board[to] = taken;
        if (taken) cnt[3 - side]++;
    }

    // 動いた直後に、動かした側が勝ったか
    const won = (mv, side) => (mv & 63) === DEN[3 - side] || cnt[3 - side] === 0;

    function evaluate(side) {
        let v = 0;
        let enemyElephant = false;
        let myElephant = false;
        for (let i = 0; i < CELLS; i++) {
            const p = board[i];
            if (p && pieceType(p) === ELEPHANT) {
                if (pieceSide(p) === side) myElephant = true;
                else enemyElephant = true;
            }
        }
        for (let i = 0; i < CELLS; i++) {
            const p = board[i];
            if (!p) continue;
            const s = pieceSide(p);
            const t = pieceType(p);
            let x = VALUE[t];
            if (t === RAT) x += (s === side ? enemyElephant : myElephant) ? 60 : 0;
            // 相手の巣への近さ（巣に近いほど大きい。ネズミ以外）
            if (t !== RAT) x += (14 - DIST[s][i]) * (t >= 5 ? 5 : 4);
            else x += (14 - DIST[s][i]) * 2;
            // 相手の罠の上は弱い
            const trap = TRAP_OWNER[i];
            if (trap && trap !== s) x -= VALUE[t] * 0.6;
            v += s === side ? x : -x;
        }
        return v;
    }

    // 駒を取る手と巣へ入る手だけを読む（読み切らないので、手番の側は何もしないという選択もできる）
    function quiesce(side, alpha, beta, ply, qply) {
        nodes++;
        if (nodes > limit) { aborted = true; return 0; }
        const stand = evaluate(side);
        if (qply >= QUIET_PLIES || ply >= MAX_PLY - 1) return stand;
        if (stand >= beta) return stand;
        if (stand > alpha) alpha = stand;
        const n = generate(side, ply, true);
        const moves = moveBuf[ply];
        let best = stand;
        for (let i = 0; i < n; i++) {
            const mv = moves[i];
            make(mv, side, ply);
            let score;
            if (won(mv, side)) score = WIN - ply;
            else score = -quiesce(3 - side, -beta, -alpha, ply + 1, qply + 1);
            unmake(mv, side, ply);
            if (aborted) return 0;
            if (score > best) {
                best = score;
                if (score > alpha) alpha = score;
                if (alpha >= beta) break;
            }
        }
        return best;
    }

    function search(side, depth, alpha, beta, ply) {
        nodes++;
        if (nodes > limit) { aborted = true; return 0; }
        if (depth <= 0 || ply >= MAX_PLY - 2) return quiesce(side, alpha, beta, ply, 0);
        const n = generate(side, ply, false);
        // 動かせる駒がなければ、手番の側の負け
        if (!n) return -(WIN - ply);
        const moves = moveBuf[ply];
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const mv = moves[i];
            const quiet = !board[mv & 63];
            make(mv, side, ply);
            let score;
            if (won(mv, side)) score = WIN - ply;
            else score = -search(3 - side, depth - 1, -beta, -alpha, ply + 1);
            unmake(mv, side, ply);
            if (aborted) return 0;
            if (score > best) {
                best = score;
                if (score > alpha) alpha = score;
                if (alpha >= beta) {
                    if (quiet) hist[mv] += depth * depth;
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
                let score;
                if (won(mv, side)) score = WIN;
                else score = -search(3 - side, d - 1, -Infinity, exact ? Infinity : -alpha, 1);
                unmake(mv, side, 0);
                if (aborted) { ok = false; break; }
                result.push({ mv, score });
                if (!exact && score > alpha) alpha = score;
            }
            if (!ok) break;
            scored = result;
            reached = d;
            // 次の深さでは、点の高い手から読む
            rootMoves = [...result].sort((a, b) => b.score - a.score).map(x => x.mv);
            if (result.some(x => x.score >= WIN - MAX_PLY) && !exact) break;
        }
        return { scored: scored.map(x => ({ from: x.mv >> 6, to: x.mv & 63, score: x.score })), depth: reached, nodes };
    }

    return { analyze };
}

/**
 * 局面を読む。
 *   board：盤（配列）／side：手番の陣営（1・2）
 *   depth：読む深さ（0 は読まず、手を並べるだけ）／exact：上を参照／nodeLimit：節の数の上限
 * 戻り値：{ scored: [{ from, to, score }], depth, nodes }（score は手番の側から見た点）
 */
export function analyze(board, side, { depth = 2, exact = true, nodeLimit = Infinity } = {}) {
    const b = toBoard(board);
    if (depth <= 0) {
        // 読まずに、動かせる手だけを並べる（巣へ入る手は勝ち、駒を取る手はその価値）
        const raw = new Int32Array(256);
        const n = generateMoves(b, side, raw);
        const scored = [];
        for (let i = 0; i < n; i++) {
            const from = raw[i] >> 6;
            const to = raw[i] & 63;
            const taken = b[to];
            const win = to === DEN[3 - side] || (taken && b.reduce((s, v) => s + (v && pieceSide(v) === 3 - side ? 1 : 0), 0) === 1);
            scored.push({ from, to, score: win ? WIN : taken ? VALUE[pieceType(taken)] : 0 });
        }
        return { scored, depth: 0, nodes: 0 };
    }
    return createSearcher(b).analyze(side, { depth, exact, nodeLimit });
}
