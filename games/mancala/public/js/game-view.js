/**
 * プレイヤーから見たビュー（JSON にできる形）
 * マンカラに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { legalMoves, scoresOf } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        pits: game.pits,
        seeds: game.seeds,
        variant: game.variant,
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        scores: scoresOf(game.board),
        // 手番の人の選べる穴（画面で光らせる）。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        moves: over ? [] : legalMoves(game.board, game.current, game.variant),
        myTurn,
        lastMove: game.lastMove ? structuredClone(game.lastMove) : null,
        winner: game.winner,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
