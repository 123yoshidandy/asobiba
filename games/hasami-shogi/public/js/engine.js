/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(81)（0 空き／1 先手／2 後手。マスの番号は rules.js と同じ）。陣営は 1 先手／2 後手。
 * 手は from*128+to の整数。駒を動かす・戻すを1手ずつ行う（取った駒は戻すときに復元する）。ルールは rules.js と同じ
 *
 * 評価（手番の側から見て出す。大きいほど有利）
 * - 取った数の差：1枚 100。五枚取りでは目標に近づくほど加点（取った数の2乗の差）
 * - 動ける先の数の差（動きやすさ）：小さく加点
 * - 盤の真ん中へ出ている駒に、わずかに加点
 *
 * 探索：アルファベータ法（ネガマックス）。深さ0で、駒を取る手だけをさらに読む（静止探索）。取る手を先に、
 * 次に、前に良かった手を先に読む。読む量は深さと節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { N, CELLS, GOAL, CORNERS, CORNER_NEIGHBORS } from './rules.js';

export const WIN = 100000;
const QUIET_PLIES = 6;        // 静止探索で読む最大の手数
const MAX_PLY = 64;

export const toBoard = (board) => Int8Array.from(board);
export const encode = (from, to) => (from << 7) | to;
export const fromOf = (mv) => mv >> 7;
export const toOf = (mv) => mv & 127;

// 各マスから4方向へ延びる、盤の中のマスの並び（RAYS[sq*4+d]）
const RAYS = (() => {
    const rays = [];
    const deltas = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (let sq = 0; sq < CELLS; sq++) {
        const r0 = Math.floor(sq / N);
        const c0 = sq % N;
        for (const [dr, dc] of deltas) {
            const line = [];
            let r = r0 + dr;
            let c = c0 + dc;
            while (r >= 0 && r < N && c >= 0 && c < N) {
                line.push(r * N + c);
                r += dr;
                c += dc;
            }
            rays.push(Int8Array.from(line));
        }
    }
    return rays;
})();
const IS_CORNER = new Uint8Array(CELLS);
CORNERS.forEach(sq => { IS_CORNER[sq] = 1; });
// 真ん中ほど大きい（0〜4）
const CENTER = Int8Array.from({ length: CELLS }, (_, sq) => {
    const r = Math.floor(sq / N);
    const c = sq % N;
    return 4 - Math.max(Math.abs(r - 4), Math.abs(c - 4));
});

// 隣のマス（ADJACENT[sq*4+d]。盤の外は -1）と、角の隣かどうか
const ADJACENT = Int8Array.from({ length: CELLS * 4 }, (_, i) => (RAYS[i].length ? RAYS[i][0] : -1));
const NEAR_CORNER = new Uint8Array(CELLS);
CORNERS.forEach(sq => CORNER_NEIGHBORS[sq].forEach(n => { NEAR_CORNER[n] = 1; }));
// 1列（9マス）の中で、pos の駒が両側へ動ける先の数（FREE[pos*512+埋まっているマスのビット]）
const FREE = Uint8Array.from({ length: N * 512 }, (_, i) => {
    const pos = i >> 9;
    const occupied = i & 511;
    let count = 0;
    for (let p = pos - 1; p >= 0 && !(occupied >> p & 1); p--) count++;
    for (let p = pos + 1; p < N && !(occupied >> p & 1); p++) count++;
    return count;
});

/**
 * 読みの本体を作る。board はこの中で書き換えるので、呼び出し側のものを渡さない
 * caps：[_, 先手が取った数, 後手が取った数]
 */
function createSearcher(board, rule, caps) {
    const cnt = [0, 0, 0];
    // 行・列の埋まり方と、陣営ごとの駒の位置（行ごとのビット）。駒を動かすたびに直す
    const rowBits = new Int32Array(N);
    const colBits = new Int32Array(N);
    const pieces = new Int32Array(3 * N);
    function put(sq, side) {
        const r = (sq / N) | 0;
        const c = sq - r * N;
        board[sq] = side;
        rowBits[r] |= 1 << c;
        colBits[c] |= 1 << r;
        pieces[side * N + r] |= 1 << c;
    }
    function lift(sq) {
        const r = (sq / N) | 0;
        const c = sq - r * N;
        pieces[board[sq] * N + r] &= ~(1 << c);
        board[sq] = 0;
        rowBits[r] &= ~(1 << c);
        colBits[c] &= ~(1 << r);
    }
    for (let i = 0; i < CELLS; i++) {
        if (!board[i]) continue;
        cnt[board[i]]++;
        put(i, board[i]);
    }
    const hist = new Int32Array(CELLS * CELLS);
    // 手の置き場（読む深さごと）
    const moveBuf = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(256));
    const keyBuf = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(256));
    const takenBuf = Array.from({ length: MAX_PLY + 1 }, () => new Int8Array(32));
    const takenLen = new Uint8Array(MAX_PLY + 1);
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;

    // from から to へ動かしたときに取れる駒を、out に書いて数を返す（盤は変えない）
    function findCaptures(from, to, side, out) {
        const enemy = 3 - side;
        let k = 0;
        for (let d = 0; d < 4; d++) {
            const next = ADJACENT[to * 4 + d];
            if (next < 0 || next === from || board[next] !== enemy) continue;
            const ray = RAYS[to * 4 + d];
            let i = 1;
            while (i < ray.length && ray[i] !== from && board[ray[i]] === enemy) i++;
            if (i < ray.length && ray[i] !== from && board[ray[i]] === side) {
                for (let j = 0; j < i; j++) out[k++] = ray[j];
            }
        }
        if (NEAR_CORNER[to]) for (let q = 0; q < 4; q++) {
            const corner = CORNERS[q];
            if (board[corner] !== enemy) continue;
            const [a, b] = CORNER_NEIGHBORS[corner];
            const ownA = a !== from && board[a] === side;
            const ownB = b !== from && board[b] === side;
            if ((to === a && ownB) || (to === b && ownA)) out[k++] = corner;
        }
        return k;
    }

    const scratch = new Int8Array(32);

    // 止まると取れるかもしれないマスに印（markId と同じ値）を付け、1つでもあれば true。
    // 動かす駒の位置を考えないので、実際に取れるマスより多いことはあるが、漏れはない
    const mark = new Int32Array(CELLS);
    let markId = 0;
    function markCaptures(side) {
        const enemy = 3 - side;
        const id = ++markId;
        let any = false;
        for (let r = 0; r < N; r++) {
            for (let bits = pieces[enemy * N + r]; bits; bits &= bits - 1) {
                const sq = r * N + 31 - Math.clz32(bits & -bits);
                for (let d = 0; d < 4; d++) {
                    // d の反対側が空きで、d の向きに相手の駒の続きを自分の駒が止めていれば、空きのマスから挟める
                    const back = ADJACENT[sq * 4 + (d ^ 1)];
                    if (back < 0 || board[back] !== 0 || mark[back] === id) continue;
                    const ray = RAYS[sq * 4 + d];
                    let i = 0;
                    while (i < ray.length && board[ray[i]] === enemy) i++;
                    if (i < ray.length && board[ray[i]] === side) {
                        mark[back] = id;
                        any = true;
                    }
                }
            }
        }
        for (let q = 0; q < 4; q++) {
            const corner = CORNERS[q];
            if (board[corner] !== enemy) continue;
            const [a, b] = CORNER_NEIGHBORS[corner];
            if (board[a] === side && board[b] === 0) { mark[b] = id; any = true; }
            if (board[b] === side && board[a] === 0) { mark[a] = id; any = true; }
        }
        return any;
    }

    // side の手を生成し、取る数・前に良かった手の順に並べる。取る手だけ（capturesOnly）にもできる。数を返す
    function generate(side, ply, capturesOnly) {
        const moves = moveBuf[ply];
        const keys = keyBuf[ply];
        let n = 0;
        if (!markCaptures(side) && capturesOnly) return 0;
        const id = markId;
        // マスの番号の小さい駒から順に
        for (let r = 0; r < N; r++) {
            for (let bits = pieces[side * N + r]; bits; bits &= bits - 1) {
                const from = r * N + 31 - Math.clz32(bits & -bits);
                for (let d = 0; d < 4; d++) {
                    const ray = RAYS[from * 4 + d];
                    for (let i = 0; i < ray.length; i++) {
                        const to = ray[i];
                        if (board[to] !== 0) break;
                        const k = mark[to] === id ? findCaptures(from, to, side, scratch) : 0;
                        if (capturesOnly && !k) continue;
                        moves[n] = (from << 7) | to;
                        keys[n] = k * 1000000 + hist[from * CELLS + to] + CENTER[to];
                        n++;
                    }
                }
            }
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
        const from = mv >> 7;
        const to = mv & 127;
        const buf = takenBuf[ply];
        const k = findCaptures(from, to, side, buf);
        lift(from);
        put(to, side);
        const enemy = 3 - side;
        // 角の駒は、はさみ取りと重なって2回並ぶことがある
        for (let i = 0; i < k; i++) if (board[buf[i]]) lift(buf[i]);
        takenLen[ply] = k;
        caps[side] += k;
        cnt[enemy] -= k;
    }

    function unmake(mv, side, ply) {
        const from = mv >> 7;
        const to = mv & 127;
        const buf = takenBuf[ply];
        const k = takenLen[ply];
        const enemy = 3 - side;
        lift(to);
        put(from, side);
        for (let i = 0; i < k; i++) put(buf[i], enemy);
        caps[side] -= k;
        cnt[enemy] += k;
    }

    // 動いた直後に、動かした側が勝ったか
    const won = (side) => (rule === 'five' ? caps[side] >= GOAL : cnt[3 - side] === 0);

    function evaluate(side) {
        const me = caps[side];
        const op = caps[3 - side];
        let v = 100 * (me - op);
        if (rule === 'five') v += 8 * (me * me - op * op);
        else v += 4 * ((cnt[side] - cnt[3 - side]) * Math.abs(cnt[side] - cnt[3 - side]));
        // 動ける先の数の差と、真ん中へ出ている分の差
        for (let s = 1; s <= 2; s++) {
            let value = 0;
            for (let r = 0; r < N; r++) {
                for (let bits = pieces[s * N + r]; bits; bits &= bits - 1) {
                    const c = 31 - Math.clz32(bits & -bits);
                    value += FREE[c * 512 + rowBits[r]] + FREE[r * 512 + colBits[c]] + CENTER[r * N + c];
                }
            }
            v += s === side ? value : -value;
        }
        return v;
    }

    // 駒を取る手だけを読む（読み切らないので、手番の側は何もしないという選択もできる）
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
            if (won(side)) score = WIN - ply;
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
            make(mv, side, ply);
            let score;
            if (won(side)) score = WIN - ply;
            else score = -search(3 - side, depth - 1, -beta, -alpha, ply + 1);
            unmake(mv, side, ply);
            if (aborted) return 0;
            if (score > best) {
                best = score;
                if (score > alpha) alpha = score;
                if (alpha >= beta) {
                    if (!takenLenOf(mv)) hist[(mv >> 7) * CELLS + (mv & 127)] += depth * depth;
                    break;
                }
            }
        }
        return best;
    }
    // 履歴の更新用：動いたあとに取れていたか（unmake 済みなので、盤から数え直す）
    function takenLenOf(mv) {
        const side = board[mv >> 7];
        return findCaptures(mv >> 7, mv & 127, side, scratch);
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
                if (won(side)) score = WIN;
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
        return { scored: scored.map(x => ({ from: x.mv >> 7, to: x.mv & 127, score: x.score })), depth: reached, nodes };
    }

    return { analyze, findCaptures };
}

/**
 * 局面を読む。
 *   board：盤（配列）／side：手番の陣営（1・2）／rule：'five'・'all'／caps：{ 1: 先手が取った数, 2: 後手が取った数 }
 *   depth：読む深さ（0 は読まず、手を並べるだけ）／exact：上を参照／nodeLimit：節の数の上限
 * 戻り値：{ scored: [{ from, to, score }], depth, nodes }（score は手番の側から見た点）
 */
export function analyze(board, side, rule, caps, { depth = 2, exact = true, nodeLimit = Infinity } = {}) {
    const searcher = createSearcher(toBoard(board), rule, [0, caps?.[1] ?? 0, caps?.[2] ?? 0]);
    if (depth <= 0) {
        // 読まずに、動かせる手だけを並べる（点は取る数）
        const scored = [];
        const b = toBoard(board);
        const buf = new Int8Array(32);
        for (let from = 0; from < CELLS; from++) {
            if (b[from] !== side) continue;
            for (let d = 0; d < 4; d++) {
                const ray = RAYS[from * 4 + d];
                for (let i = 0; i < ray.length && b[ray[i]] === 0; i++) {
                    const k = searcher.findCaptures(from, ray[i], side, buf);
                    const total = (caps?.[side] ?? 0) + k;
                    const win = rule === 'five' ? total >= GOAL : false;
                    scored.push({ from, to: ray[i], score: win ? WIN : k * 100 });
                }
            }
        }
        // 全取りで最後の1枚を取る手も、勝ちとして数える
        if (rule === 'all') {
            const remaining = b.reduce((s, v) => s + (v === 3 - side ? 1 : 0), 0);
            scored.forEach(m => { if (m.score / 100 >= remaining && remaining > 0) m.score = WIN; });
        }
        return { scored, depth: 0, nodes: 0 };
    }
    return searcher.analyze(side, { depth, exact, nodeLimit });
}
