/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(64)（0 空き／1 先手／2 後手。マスの番号は rules.js と同じ）。陣営は 1 先手／2 後手。
 * 手は from*64+to の整数。駒を動かす・戻すを1手ずつ行う（取った駒は戻すときに復元する）。ルールは rules.js と同じ
 * 動く距離を決める「一直線の上の駒の数」は、縦・横・斜め2本の線ごとの数を持ち、動かすたびに更新する
 *
 * 評価（手番の側から見て出す。大きいほど有利）：自分の駒のつながり具合から相手の分を引く
 * - 連結した塊の数（少ないほど良い）／駒の散らばり（重心からの距離の合計。小さいほど良い）／隣り合う駒の組の数／盤の真ん中へ寄った駒
 * 勝ち：動かした側が連結したら勝ち（相手も同時なら動かした側）。動かした結果、相手だけが連結したら相手の勝ち
 *
 * 探索：アルファベータ法。駒を取る手・前に良かった手を先に読む。深さを1から増やす反復深化。
 * 読む量は深さと節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { N, CELLS } from './rules.js';

export const WIN = 100000;
const SEARCH_PLY = 64;

export const toBoard = (board) => Int8Array.from(board);
export const encode = (from, to) => (from << 6) | to;
export const fromOf = (mv) => mv >> 6;
export const toOf = (mv) => mv & 63;

const DELTAS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
const DIR_AXIS = [0, 0, 1, 1, 2, 3, 3, 2];

// 各マスから8方向へ延びる、盤の中のマスの並び（RAYS[sq*8+d]）
const RAYS = (() => {
    const rays = [];
    for (let sq = 0; sq < CELLS; sq++) {
        const r0 = Math.floor(sq / N);
        const c0 = sq % N;
        for (const [dr, dc] of DELTAS) {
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

// マスごとの、線の番号（縦 0〜7・横 8〜15・左上〜右下 16〜30・右上〜左下 31〜45）
const LINE_OF = (() => {
    const table = new Int8Array(CELLS * 4);
    for (let sq = 0; sq < CELLS; sq++) {
        const r = Math.floor(sq / N);
        const c = sq % N;
        table[sq * 4] = c;
        table[sq * 4 + 1] = 8 + r;
        table[sq * 4 + 2] = 16 + (r - c + 7);
        table[sq * 4 + 3] = 31 + (r + c);
    }
    return table;
})();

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

// 真ん中ほど大きい（0〜3）
const CENTER = Int8Array.from({ length: CELLS }, (_, sq) => {
    const r = Math.floor(sq / N);
    const c = sq % N;
    return Math.floor(3.5 - Math.max(Math.abs(2 * r - 7), Math.abs(2 * c - 7)) / 2);
});

/**
 * 読みの本体を作る。board はこの中で書き換えるので、呼び出し側のものを渡さない
 */
function createSearcher(board) {
    const cnt = [0, 0, 0];
    const lines = new Int8Array(46);
    for (let i = 0; i < CELLS; i++) {
        if (!board[i]) continue;
        cnt[board[i]]++;
        for (let a = 0; a < 4; a++) lines[LINE_OF[i * 4 + a]]++;
    }
    const hist = new Int32Array(CELLS * CELLS);
    const moveBuf = Array.from({ length: SEARCH_PLY + 1 }, () => new Int32Array(160));
    const keyBuf = Array.from({ length: SEARCH_PLY + 1 }, () => new Int32Array(160));
    const capBuf = new Int8Array(SEARCH_PLY + 1);   // その深さの手で取った駒の陣営（0 は取っていない）
    const seen = new Int32Array(CELLS);
    let stamp = 0;
    const stack = new Int8Array(CELLS);
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;

    // side の手を生成し、取る手・前に良かった手の順に並べる。数を返す
    function generate(side, ply) {
        const moves = moveBuf[ply];
        const keys = keyBuf[ply];
        let n = 0;
        for (let from = 0; from < CELLS; from++) {
            if (board[from] !== side) continue;
            for (let d = 0; d < 8; d++) {
                const dist = lines[LINE_OF[from * 4 + DIR_AXIS[d]]];
                const ray = RAYS[from * 8 + d];
                if (dist > ray.length) continue;
                let ok = true;
                for (let i = 0; i < dist - 1; i++) {
                    const v = board[ray[i]];
                    if (v && v !== side) { ok = false; break; }
                }
                if (!ok) continue;
                const to = ray[dist - 1];
                const v = board[to];
                if (v === side) continue;
                moves[n] = (from << 6) | to;
                keys[n] = (v ? 1000000 : 0) + hist[from * CELLS + to] + CENTER[to] - CENTER[from];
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
        for (let a = 0; a < 4; a++) lines[LINE_OF[from * 4 + a]]--;
        if (v) cnt[v]--;
        else for (let a = 0; a < 4; a++) lines[LINE_OF[to * 4 + a]]++;
    }

    function unmake(mv, side, ply) {
        const from = mv >> 6;
        const to = mv & 63;
        const v = capBuf[ply];
        board[from] = side;
        board[to] = v;
        for (let a = 0; a < 4; a++) lines[LINE_OF[from * 4 + a]]++;
        if (v) cnt[v]++;
        else for (let a = 0; a < 4; a++) lines[LINE_OF[to * 4 + a]]--;
    }

    // side の駒の特徴：塊の数・いちばん大きい塊・散らばり・隣り合う組・真ん中への寄り
    const feat = { comps: 0, spread: 0, pairs: 0, central: 0 };
    function features(side) {
        const total = cnt[side];
        let comps = 0;
        let sr = 0;
        let sc = 0;
        let pairs = 0;
        let central = 0;
        stamp++;
        for (let sq = 0; sq < CELLS; sq++) {
            if (board[sq] !== side) continue;
            sr += sq >> 3;
            sc += sq & 7;
            central += CENTER[sq];
            const nb = NEIGH[sq];
            for (let i = 0; i < nb.length; i++) if (nb[i] > sq && board[nb[i]] === side) pairs++;
            if (seen[sq] === stamp) continue;
            comps++;
            let top = 0;
            stack[top++] = sq;
            seen[sq] = stamp;
            while (top) {
                const cur = stack[--top];
                const nn = NEIGH[cur];
                for (let i = 0; i < nn.length; i++) {
                    const t = nn[i];
                    if (board[t] === side && seen[t] !== stamp) {
                        seen[t] = stamp;
                        stack[top++] = t;
                    }
                }
            }
        }
        const mr = sr / total;
        const mc = sc / total;
        let spread = 0;
        for (let sq = 0; sq < CELLS; sq++) {
            if (board[sq] !== side) continue;
            spread += Math.max(Math.abs((sq >> 3) - mr), Math.abs((sq & 7) - mc));
        }
        feat.comps = comps;
        feat.spread = spread;
        feat.pairs = pairs;
        feat.central = central;
        return comps;
    }

    // side の駒が連結しているか（塊の数だけを調べる軽い版）
    function connected(side) {
        const total = cnt[side];
        if (total <= 1) return true;
        let start = 0;
        while (board[start] !== side) start++;
        stamp++;
        let top = 0;
        let reached = 1;
        stack[top++] = start;
        seen[start] = stamp;
        while (top) {
            const nn = NEIGH[stack[--top]];
            for (let i = 0; i < nn.length; i++) {
                const t = nn[i];
                if (board[t] === side && seen[t] !== stamp) {
                    seen[t] = stamp;
                    reached++;
                    stack[top++] = t;
                }
            }
        }
        return reached === total;
    }

    function score(side) {
        features(side);
        const mine = 70 * (1 - feat.comps) - 9 * feat.spread + 5 * feat.pairs + 3 * feat.central;
        features(3 - side);
        const theirs = 70 * (1 - feat.comps) - 9 * feat.spread + 5 * feat.pairs + 3 * feat.central;
        return Math.round(mine - theirs);
    }

    // 動いた直後の結果：動かした側の勝ちなら 1、相手の勝ち（相手だけが連結）なら -1、どちらでもなければ 0
    function outcome(side) {
        if (connected(side)) return 1;
        if (connected(3 - side)) return -1;
        return 0;
    }

    function search(side, depth, alpha, beta, ply) {
        nodes++;
        if (nodes > limit) { aborted = true; return 0; }
        if (depth <= 0 || ply >= SEARCH_PLY - 2) return score(side);
        const n = generate(side, ply);
        if (!n) return -(WIN - ply);
        const moves = moveBuf[ply];
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const mv = moves[i];
            make(mv, side, ply);
            const out = outcome(side);
            let value;
            if (out) value = out > 0 ? WIN - ply : -(WIN - ply);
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
        const n0 = generate(side, 0);
        let rootMoves = Array.from(moveBuf[0].subarray(0, n0));
        let scored = rootMoves.map(mv => ({ mv, score: 0 }));
        let reached = 0;
        for (let d = 1; d <= Math.max(1, depth); d++) {
            const result = [];
            let alpha = -Infinity;
            let ok = true;
            for (const mv of rootMoves) {
                make(mv, side, 0);
                const out = outcome(side);
                let value;
                if (out) value = out > 0 ? WIN : -WIN;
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

    // 読まずに、手を並べる（点は、その手で勝てれば WIN、相手を勝たせてしまうなら -WIN、それ以外は 0）
    function listMoves(side) {
        const n = generate(side, 0);
        const moves = Array.from(moveBuf[0].subarray(0, n));
        return moves.map(mv => {
            make(mv, side, 0);
            const out = outcome(side);
            unmake(mv, side, 0);
            return { from: mv >> 6, to: mv & 63, score: out > 0 ? WIN : out < 0 ? -WIN : 0 };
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
