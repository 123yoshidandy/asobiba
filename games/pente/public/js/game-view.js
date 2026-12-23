/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ペンテに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { countStones } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        blackSeat: game.blackSeat ?? 0,
        restrict: game.options.restrict ?? 'none',
        phase: game.phase,
        ply: game.ply,
        pairs: [...game.pairs],
        counts: countStones(game.board),
        // 置けるマス。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : game.moves(),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove, captured: [...game.lastMove.captured] } : null,
        winner: game.winner,
        winLine: game.winLine ? [...game.winLine] : null,
        winBy: game.winBy,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
