/**
 * 探索（DOM に依存しない）
 * 種まきの結果（applyMove）をたどる、αβ 枝刈りの先読み。続けて打てる（ストアで終わる）手は、同じ席がもう一度動く
 * 評価は、ストアの差（自分 - 相手）を主に、側に残る種の差を少しだけ足す。終わった局面は勝ち負けの大きな値
 * オワリは、取られやすい穴（1個か2個）の数も評価に足す
 * 深さは「手」の数で、続けて打つ手も1手に数える。時間は使わず、深さと局面の数で打ち切る
 */

import { applyMove, legalMoves, storeOf, sideSeeds, oppositeOf, pitsIn, pitsOf } from './rules.js';

export const WIN = 10000;

// 終わった局面の値（seat から見て）
const finalValue = (board, seat) => {
    const diff = board[storeOf(seat, pitsIn(board))] - board[storeOf(1 - seat, pitsIn(board))];
    return diff === 0 ? 0 : diff > 0 ? WIN + diff : -WIN + diff;
};

// 局面の値（seat から見て）。ストアが半分を超えれば、残りがどうでも勝ちが決まる
function evaluate(board, seat, variant) {
    const pits = pitsIn(board);
    const mine = board[storeOf(seat, pits)];
    const theirs = board[storeOf(1 - seat, pits)];
    const HALF = board.reduce((sum, n) => sum + n, 0) / 2;
    if (mine > HALF) return WIN + mine - theirs;
    if (theirs > HALF) return -WIN + mine - theirs;
    const weak = variant === 'oware' ? weakPits(board, 1 - seat) - weakPits(board, seat) : 0;
    return 0.25 * weak + (mine - theirs) + 0.15 * (sideSeeds(board, seat) - sideSeeds(board, 1 - seat));
}

// 次に蒔かれると2個か3個になりうる穴の数（オワリ）
const weakPits = (board, seat) => pitsOf(seat, pitsIn(board)).filter(i => board[i] === 1 || board[i] === 2).length;

// 良さそうな手から読む（枝刈りが効く）：続けて打てる手・取れる手・ストアに近い穴
function ordered(board, seat, variant) {
    if (variant === 'oware') {
        return legalMoves(board, seat, variant)
            .map(pit => ({ pit, rank: (applyMove(board, seat, pit, variant).captured?.count ?? 0) * 100 + board[pit] }))
            .sort((a, b) => b.rank - a.rank).map(m => m.pit);
    }
    const pits = pitsIn(board);
    const store = storeOf(seat, pits);
    // コンカクは拾い直しで行き先が変わるので、まいた結果で順を決める
    if (variant === 'congkak') {
        return legalMoves(board, seat, variant).map(pit => {
            const r = applyMove(board, seat, pit, variant);
            return { pit, rank: (r.extra ? 1000 : 0) + r.board[store] - board[store] };
        }).sort((a, b) => b.rank - a.rank).map(m => m.pit);
    }
    return legalMoves(board, seat).map(pit => {
        const distance = (store - pit + board.length) % board.length;
        let rank = 20 - distance;
        if (board[pit] === distance) rank += 100;
        else if (board[pit] < distance) {
            // 手前の空の穴で終わり、向かいに種があれば取れる
            const land = pit + board[pit];
            if (board[land] === 0 && board[oppositeOf(land, pits)] > 0) rank += 60 + board[oppositeOf(land, pits)];
        }
        return { pit, rank };
    }).sort((a, b) => b.rank - a.rank).map(m => m.pit);
}

/**
 * 席 seat の全手を読んで、値を付ける
 * opt: { depth, maxDepth, nodeLimit, variant }。maxDepth があれば、depth から maxDepth まで深くしながら、局面の数が nodeLimit を超えるまで読む
 * 返り値: { scored: [{ pit, score }], depth, nodes }（scored は元の順＝穴の番号の小さい順）
 */
export function analyze(board, seat, opt = {}) {
    const variant = opt.variant ?? 'kalah';
    const moves = legalMoves(board, seat, variant);
    if (!moves.length) return { scored: [], depth: 0, nodes: 0 };
    const startDepth = opt.depth ?? 4;
    const maxDepth = Math.max(startDepth, opt.maxDepth ?? startDepth);
    const limit = opt.nodeLimit ?? Infinity;
    let nodes = 0;
    let aborted = false;

    // mover の手番で、depth 手先まで読む。値は常に root（seat）から見た値
    const search = (b, mover, depth, alpha, beta) => {
        if (++nodes > limit) {
            aborted = true;
            return evaluate(b, seat, variant);
        }
        if (depth === 0) return evaluate(b, seat, variant);
        const list = ordered(b, mover, variant);
        const maximizing = mover === seat;
        let best = maximizing ? -Infinity : Infinity;
        for (const pit of list) {
            const r = applyMove(b, mover, pit, variant);
            let value;
            if (r.over) value = finalValue(r.board, seat);
            else value = search(r.board, r.extra ? mover : 1 - mover, depth - 1, alpha, beta);
            if (aborted) return value;
            if (maximizing) {
                if (value > best) best = value;
                if (best > alpha) alpha = best;
            } else {
                if (value < best) best = value;
                if (best < beta) beta = best;
            }
            if (alpha >= beta) break;
        }
        return best;
    };

    const run = (depth) => {
        let alpha = -Infinity;
        const scored = [];
        for (const pit of ordered(board, seat, variant)) {
            const r = applyMove(board, seat, pit, variant);
            let value;
            if (r.over) value = finalValue(r.board, seat);
            else value = search(r.board, r.extra ? seat : 1 - seat, depth - 1, -Infinity, Infinity);
            if (aborted) return null;
            scored.push({ pit, score: value });
            if (value > alpha) alpha = value;
        }
        return scored.sort((a, b) => a.pit - b.pit);
    };

    let result = null;
    let reached = 0;
    for (let depth = startDepth; depth <= maxDepth; depth++) {
        aborted = false;
        const scored = run(depth);
        if (!scored) {
            if (!result) {
                // 最初の深さで上限を超えたら、上限なしで読み直す（最低限の深さは必ず読む）
                nodes = 0;
                return analyze(board, seat, { depth: startDepth, maxDepth: startDepth, variant });
            }
            break;
        }
        result = scored;
        reached = depth;
        // 勝ち負けが決まっていれば、これ以上深く読まない
        if (scored.every(s => Math.abs(s.score) > WIN / 2) || scored.some(s => s.score > WIN / 2)) break;
    }
    return { scored: result, depth: reached, nodes };
}
