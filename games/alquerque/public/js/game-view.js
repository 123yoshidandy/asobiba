/**
 * プレイヤーから見たビュー（JSON にできる形）
 * アルケルクに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        ply: game.ply,
        quiet: game.quiet,
        // 最後に取りがあってからの局面（駒の並びと手番）と、現れた回数。CPU が、同じ局面の繰り返し（引き分け）を避けるのに使う
        seen: Object.fromEntries(game.seen),
        captured: [...game.captured],
        pieces: game.pieces(),
        // 指せる手（取れるなら取りだけ）。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : game.moves().map(m => ({ ...m, path: [...m.path], over: [...m.over] })),
        myTurn,
        lastMove: game.lastMove ? structuredClone(game.lastMove) : null,
        winner: game.winner,
        winReason: game.winReason,
        draw: game.isDraw(),
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
