/**
 * プレイヤーから見たビュー（JSON にできる形）
 * 隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { viewOf, MAX_TURNS } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        state: viewOf(game.state),
        current: game.current,
        firstSeat: game.firstSeat,
        phase: game.phase,
        step: game.step(),
        ply: game.ply,
        repeat: over ? 0 : game.repeatCount(),
        movesLeft: MAX_TURNS && !over ? MAX_TURNS - game.turns : null,
        // 手番の人の合法手。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        legal: structuredClone(game.legal(game.current)),
        myTurn: !over && seat !== null && seat !== undefined && game.current === seat,
        lastMove: structuredClone(game.lastMove),
        winner: game.winner,
        reason: game.reason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: structuredClone(game.events)
    };
}
