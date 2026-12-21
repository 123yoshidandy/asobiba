/**
 * プレイヤーから見たビュー（JSON にできる形）
 * 四目並べに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { legalColumns, countDiscs } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        size: game.size ?? '7x6',
        cols: game.cols ?? 7,
        rows: game.rows ?? 6,
        misere: Boolean(game.misere),
        board: [...game.board],
        current: game.current,
        redSeat: game.redSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        counts: countDiscs(game.board),
        // 落とせる列。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : legalColumns(game.board),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        winLine: game.winLine ? [...game.winLine] : null,
        over,
        logs: game.logs.slice(Math.max(0, since)),
        logCount: game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
