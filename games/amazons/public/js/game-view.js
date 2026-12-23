/**
 * プレイヤーから見たビュー（JSON にできる形）
 * アマゾンに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { countArrows } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        size: game.size,
        board: [...game.board],
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        arrows: countArrows(game.board),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
