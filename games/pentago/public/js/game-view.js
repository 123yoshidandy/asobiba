/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ペンタゴに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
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
        firstSeat: game.firstSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        counts: countStones(game.board),
        // 置けるマス。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : legalMoves(game.board),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        draw: !!game.draw,
        // 4人の盤だけ：盤の種類と、勝った席の全部
        ...(game.xl ? { xl: true, winners: [...game.winningSeats()] } : {}),
        winLines: game.winLines.map(l => ({ color: l.color, cells: [...l.cells] })),
        byRotation: game.wonByRotation(),
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
