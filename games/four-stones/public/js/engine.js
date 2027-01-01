/**
 * CPU の読み（DOM に依存しない）：アルファベータ法（ネガマックス）
 * 手を作る・進める・点を付けるのは rules.js。深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 */

import { legalCommands, applyTo, evaluate, pushOf } from './rules.js';

export const WIN = 1000000;
const ABORT = Symbol('abort');

export function analyze(state, opt) {
    let nodes = 0;
    let limit = Infinity;
    // state を color が打ったあとの局面の、color から見た点
    const value = (next, color, depth, alpha, beta, ply) => {
        if (next.winner) return next.winner === 3 ? 0 : next.winner === color ? WIN - ply : -WIN + ply;
        return next.turn === color
            ? nega(next, depth, alpha, beta, ply)
            : -nega(next, depth, -beta, -alpha, ply);
    };
    const nega = (node, depth, alpha, beta, ply) => {
        if (++nodes > limit) throw ABORT;
        const color = node.turn;
        if (depth <= 0) return evaluate(node, color);
        const all = legalCommands(node);
        if (!all.length) return evaluate(node, color);
        // 相手の石を押す手から読むと、枝を早く切れる（それぞれの中の順は変えない）
        const list = [];
        const quiet = [];
        for (const c of all) (pushOf(node, color, c.board2, c.from2, c.dir, c.dist) ? list : quiet).push(c);
        for (const c of quiet) list.push(c);
        let best = -Infinity;
        for (const command of list) {
            const v = value(applyTo(node, command), color, depth - 1, alpha, beta, ply + 1);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    };

    const roots = legalCommands(state).map(command => ({ command, next: applyTo(state, command) }));
    if (!roots.length) return { scored: [], depth: 0, nodes: 0 };
    let scored = roots.map(r => ({ ...r, score: 0 }));
    let reached = 0;
    for (let depth = 1; depth <= (opt.maxDepth ?? opt.depth); depth++) {
        limit = depth > opt.depth ? (opt.nodeLimit ?? Infinity) : Infinity;
        if (depth <= opt.depth) nodes = 0;
        const order = [...scored].sort((a, b) => b.score - a.score);
        try {
            // 根は、いちばんよい手との差が雑音の幅より大きい手を、早く打ち切る
            let top = -Infinity;
            scored = order.map((r) => {
                const score = value(r.next, state.turn, depth - 1, top - (opt.noise ?? 0) - 1, Infinity, 1);
                if (score > top) top = score;
                return { ...r, score };
            });
            reached = depth;
        } catch (error) {
            if (error !== ABORT) throw error;
            break; // 途中の読みは捨てて、前の深さの答えを使う
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored: scored.map(({ command, score }) => ({ command, score })), depth: reached, nodes };
}
