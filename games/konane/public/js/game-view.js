/**
 * プレイヤーから見たビュー（JSON にできる形）
 * コナネに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        size: game.n,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        phase: game.phase,
        gap: game.gap,
        ply: game.ply,
        captured: [...game.captured],
        pieces: game.pieces(),
        // 取り除ける石（最初の2手）と、動かせる手（動かす段階）。2人で1台を使うときも、手番の人の分として入れる
        removable: over ? [] : game.removable(),
        moves: over ? [] : game.moves().map(m => ({ ...m, over: [...m.over] })),
        myTurn,
        lastMove: game.lastMove ? structuredClone(game.lastMove) : null,
        winner: game.winner,
        winReason: game.winReason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
