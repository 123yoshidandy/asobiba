/**
 * プレイヤーから見たビュー（JSON にできる形）
 * きつねとがちょうに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { countGeese } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        variant: game.variant,
        geese: game.options.geese,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        foxSeat: game.foxSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        stall: game.stall,
        left: countGeese(game.board),
        captured: game.captured,
        // 動かせる手（飛び越えの途中で止まる手も含む）。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : game.moves().map(m => ({ from: m.from, to: m.to, path: [...m.path], capture: m.caps.length, fwd: m.fwd === true })),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove, path: [...game.lastMove.path], captured: [...game.lastMove.captured] } : null,
        winner: game.winner,
        winReason: game.winReason,
        winSq: game.winSq,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
