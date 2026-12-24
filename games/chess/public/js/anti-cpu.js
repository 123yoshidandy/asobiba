/**
 * 「負けたほうが勝ち」の CPU の読み（DOM に依存しない）
 * 指せる手がなくなった手番の側が勝ち。取れる手は必ず取る決まりなので、取り合いは最後まで読む
 * 評価は、自分の駒が少なく、指せる手が多い（取らされにくい）ほど良い。読む量は局面の数で打ち切る
 * 返り値は engine.js の search と同じ形（{ move, score, depth, nodes, scored }）
 */

import { moveFrom, moveTo } from './rules.js';
import { MATE } from './engine.js';

const INF = 32000;
const MAX_PLY = 60;
const WEIGHT = [0, 1, 3, 3, 4, 5, 3];   // 残っていると困る度合い（ポーン・ナイト・ビショップ・ルーク・クイーン・キング）

function evaluate(pos, mobility) {
    let score = 0;
    for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88) {
            sq += 7;
            continue;
        }
        const p = pos.board[sq];
        if (p) score += (p >> 3) === pos.turn ? -WEIGHT[p & 7] : WEIGHT[p & 7];
    }
    return score * 40 + Math.min(mobility, 30) * 4;
}

export function antiSearch(pos, opt = {}, gameKeys = [[pos.hashLo, pos.hashHi]]) {
    const limit = opt.nodeLimit ?? 100000;
    const deadline = Date.now() + (opt.maxMs ?? 8000);
    const seen = gameKeys.map(([lo, hi]) => `${lo},${hi}`);
    const killers = [];
    let nodes = 0;
    let abort = false;

    const negamax = (depth, alpha, beta, ply) => {
        if (++nodes > limit || ((nodes & 1023) === 0 && Date.now() > deadline)) {
            abort = true;
            return 0;
        }
        const moves = pos.legalMoves();
        if (!moves.length) return MATE - ply;   // 手番の側の勝ち
        const key = `${pos.hashLo},${pos.hashHi}`;
        if (pos.halfmove >= 100 || seen.includes(key) || pos.deadBishops()) return 0;
        const forced = pos.isCapture(moves[0]);
        if (ply >= MAX_PLY || (depth <= 0 && !forced)) return evaluate(pos, moves.length);
        const at = moves.indexOf(killers[ply]);
        if (at > 0) [moves[0], moves[at]] = [moves[at], moves[0]];
        // 手が1つだけなら、深さに数えない
        const next = moves.length === 1 ? depth : depth - 1;
        seen.push(key);
        let best = -INF;
        for (const m of moves) {
            pos.makeUnchecked(m);
            const score = -negamax(next, -beta, -alpha, ply + 1);
            pos.unmake();
            if (abort) break;
            if (score > best) best = score;
            if (score > alpha) alpha = score;
            if (alpha >= beta) {
                killers[ply] = m;
                break;
            }
        }
        seen.pop();
        return best;
    };

    const rootMoves = pos.legalMoves().sort((a, b) => moveFrom(a) - moveFrom(b) || moveTo(a) - moveTo(b));
    const result = { move: rootMoves[0] ?? 0, score: 0, depth: 0, nodes: 0, scored: null };
    if (!rootMoves.length) return result;
    const maxDepth = opt.maxDepth ?? 4;
    for (let depth = 1; depth <= maxDepth && !abort; depth++) {
        const scored = [];
        let alpha = -INF;
        for (const m of rootMoves) {
            pos.makeUnchecked(m);
            // 弱い強さは、根の手すべての正確な点を使う
            const score = -negamax(depth - 1, -INF, opt.scoreAll ? INF : -alpha, 1);
            pos.unmake();
            if (abort) break;
            scored.push({ move: m, score });
            if (score > alpha) alpha = score;
        }
        if (abort) break;
        scored.sort((a, b) => b.score - a.score);
        rootMoves.splice(0, rootMoves.length, ...scored.map(x => x.move));
        Object.assign(result, { move: scored[0].move, score: scored[0].score, depth, scored: opt.scoreAll ? scored : null });
        if (Math.abs(result.score) > MATE - 200) break;
    }
    result.nodes = nodes;
    return result;
}
