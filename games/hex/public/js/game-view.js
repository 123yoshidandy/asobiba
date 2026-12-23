/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ヘックスに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { legalMoves, countStones } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        redSeat: game.redSeat ?? 0,
        swapEnabled: !!game.options.swap,
        swapped: !!game.swapped,
        // 今、手番の人がスワップできるか（2人で1台を使うときも、手番の人の分として入れる）
        canSwap: game.canSwap(game.current),
        phase: game.phase,
        ply: game.ply,
        counts: countStones(game.board),
        // 置けるマス。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : legalMoves(game.board),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        winLine: game.winLine ? [...game.winLine] : null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
