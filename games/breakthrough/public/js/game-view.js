/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ブレイクスルーに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { countPieces } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        size: game.size,
        ...(game.knight ? { knight: true } : {}),
        ...(game.swapEnabled ? { swapEnabled: true, swapped: game.swapped, canSwap: game.canSwap() } : {}),
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        orangeSeat: game.orangeSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        counts: countPieces(game.board),
        // 動かせる手。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : game.moves().map(m => ({ ...m })),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        winReason: game.winReason,
        winSq: game.winSq,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
