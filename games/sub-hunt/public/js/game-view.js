/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 潜水艦の場所と航跡は、潜る側本人にだけ見せる（終わった回と、ゲームが終わったあとは全員に見せる）
 * 調べた結果と動いた方角は、全員に見せる。画面はビューだけを見て描く
 */

import { destinations } from './rules.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const open = game.phase === 'end' || (seat !== null && seat === game.subSeat);
    return {
        you: seat,
        solo: game.solo,
        size: game.size,
        difficulty: game.options.difficulty,
        phase: game.phase,
        round: game.round,
        searcher: game.searcher,
        turn: game.actors()[0] ?? null,
        turns: game.turns,
        limit: game.limit,
        history: structuredClone(game.history),
        results: structuredClone(game.results),
        sub: open ? game.sub : null,
        track: open ? game.track.slice() : [],
        moves: game.phase === 'move' && seat === game.subSeat ? destinations(game.size, game.sub).map(d => d.cell) : [],
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
