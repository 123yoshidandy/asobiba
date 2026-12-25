/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は rules.js と同じ（45要素。0 空き／1 白／2 黒）。読みの単位は「番」：連続して取る動きのどこで止めるかも含めて、
 * 1番として指せるすべての動き（steps の並び）を数え上げて読む
 *
 * 評価（手番の側から見て出す。大きいほど手番の側が有利）
 * - 駒の数の差：1個につき 100
 * - 位置：斜めの線がある点（(行+列) が偶数）と、盤の中央に近い点を少し加点
 * - 取れる形：手番の側が、すぐ取れる最多の数（連続は見ない）を加点（読みの先端の取りを見落とさないため）
 *
 * 探索：アルファベータ法（ネガマックス）。相手の駒がなくなれば勝ち。指せる動きがなければ負け。
 * 読む量は深さと探索する節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { CELLS, WHITE, BLACK, rowOf, colOf, hasDiagonals, captureSteps, openingSteps, applyStep, undoStep, visitedMask, velaActive, velaSteps } from './rules.js';

export const WIN = 100000;
const PIECE = 100;
const THREAT = 38;

// 位置の点（中央ほど高く、斜めの線がある点に加点）
const POS = Int8Array.from({ length: CELLS }, (_, sq) => {
    const dr = Math.abs(rowOf(sq) - 2);
    const dc = Math.abs(colOf(sq) - 4);
    return 6 - dr * 2 - dc + (hasDiagonals(sq) ? 3 : 0);
});

/**
 * side の番に指せる「番」の一覧 [{ steps: [step, ...], caps }]。
 * chain（{ sq, visited, lastDir }）があれば、連続して取る途中から。その場合、steps が空の番（ここで止める）も含む。
 * 盤は一時的に書き換えるが、戻して返す。
 */
export function enumerateTurns(board, side, chain = null, vela = false) {
    // ヴェラの前半は、1番が1つの動き
    if (!chain && velaActive(board, vela)) return velaSteps(board, side).map(st => ({ steps: [st], caps: st.caps.length }));
    const turns = [];
    const visited = new Uint8Array(CELLS);
    const prefix = [];
    const extend = (pos, lastDir, caps) => {
        for (const st of captureSteps(board, pos, side, visited, lastDir)) {
            applyStep(board, st, side);
            visited[st.to] = 1;
            prefix.push(st);
            const total = caps + st.caps.length;
            turns.push({ steps: [...prefix], caps: total });
            extend(st.to, st.d, total);
            prefix.pop();
            visited[st.to] = 0;
            undoStep(board, st, side);
        }
    };
    if (chain) {
        turns.push({ steps: [], caps: 0 });
        for (const sq of chain.visited) visited[sq] = 1;
        extend(chain.sq, chain.lastDir, 0);
        return turns;
    }
    for (const st of openingSteps(board, side)) {
        applyStep(board, st, side);
        if (st.kind === 'paika') {
            turns.push({ steps: [st], caps: 0 });
        } else {
            visited[st.from] = 1;
            visited[st.to] = 1;
            prefix.push(st);
            turns.push({ steps: [st], caps: st.caps.length });
            extend(st.to, st.d, st.caps.length);
            prefix.pop();
            visited[st.from] = 0;
            visited[st.to] = 0;
        }
        undoStep(board, st, side);
    }
    return turns;
}

class Search {
    constructor(board, nodeLimit = Infinity, vela = false) {
        this.b = Int8Array.from(board);
        this.vela = vela;
        this.nodes = 0;
        this.limit = nodeLimit;
        this.aborted = false;
        this.cnt = [0, 0, 0];
        for (let i = 0; i < CELLS; i++) this.cnt[this.b[i]]++;
    }

    gen(side, chain = null) {
        const turns = enumerateTurns(this.b, side, chain, this.vela);
        turns.sort((x, y) => y.caps - x.caps);
        return turns;
    }

    make(turn, side) {
        for (const st of turn.steps) {
            applyStep(this.b, st, side);
            this.cnt[3 - side] -= st.caps.length;
        }
    }

    unmake(turn, side) {
        for (let i = turn.steps.length - 1; i >= 0; i--) {
            const st = turn.steps[i];
            undoStep(this.b, st, side);
            this.cnt[3 - side] += st.caps.length;
        }
    }

    evaluate(side) {
        const { b } = this;
        let score = (this.cnt[side] - this.cnt[3 - side]) * PIECE;
        let best = 0;
        for (let sq = 0; sq < CELLS; sq++) {
            const v = b[sq];
            if (!v) continue;
            score += v === side ? POS[sq] : -POS[sq];
            if (v === side) {
                for (const st of captureSteps(b, sq, side)) if (st.caps.length > best) best = st.caps.length;
            }
        }
        return score + THREAT * best;
    }

    search(side, depth, alpha, beta, ply) {
        if (++this.nodes > this.limit) {
            this.aborted = true;
            return 0;
        }
        if (depth <= 0) return this.evaluate(side);
        const turns = this.gen(side);
        if (!turns.length) return -(WIN - ply);
        let best = -Infinity;
        for (const turn of turns) {
            this.make(turn, side);
            const value = this.cnt[3 - side] === 0 ? WIN - ply : -this.search(3 - side, depth - 1, -beta, -alpha, ply + 1);
            this.unmake(turn, side);
            if (this.aborted) return 0;
            if (value > best) best = value;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best;
    }
}

// side の番の局面を読んで、番ごとの点を出す。{ scored: [{ steps, caps, score }], nodes }
// chain：連続して取る途中の状態（なければ null）
// opt: depth（読む番の数）、exact（true なら、すべての番を同じ窓で読み、点を正確に出す）、
//      nodeLimit（探索する節の数の上限。深さを 1 から増やしながら読み、上限を超えたら、最後に読み切れた深さの結果を返す）
export function analyze(board, side, chain, { depth = 1, exact = true, nodeLimit = Infinity, vela = false } = {}) {
    const s = new Search(board, nodeLimit, vela);
    const rootTurns = s.gen(side, chain);
    let result = null;
    let order = null;
    const first = nodeLimit !== Infinity ? 1 : Math.max(depth, 1);
    for (let d = first; d <= Math.max(depth, 1); d++) {
        const turns = order ? order.map(o => o.turn) : rootTurns;
        let alpha = -Infinity;
        const scored = [];
        s.aborted = false;
        for (const turn of turns) {
            s.make(turn, side);
            const score = s.cnt[3 - side] === 0 ? WIN : -s.search(3 - side, d - 1, -Infinity, exact ? Infinity : -alpha, 1);
            s.unmake(turn, side);
            if (s.aborted) break;
            if (score > alpha) alpha = score;
            scored.push({ turn, steps: turn.steps, caps: turn.caps, score });
        }
        if (s.aborted) break;
        scored.sort((x, y) => y.score - x.score);
        result = scored;
        order = scored;
        if (scored.length && scored[0].score >= WIN - 50) break;
    }
    if (!result) result = rootTurns.map(turn => ({ turn, steps: turn.steps, caps: turn.caps, score: 0 }));
    return { scored: result, nodes: s.nodes };
}

export { WHITE, BLACK, visitedMask };
