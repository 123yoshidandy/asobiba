/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ラインズ・オブ・アクションに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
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
        phase: game.phase,
        ply: game.ply,
        captured: [...game.captured],
        pieces: game.pieces(),
        // 席ごとの、いちばん大きい連結した塊の駒の数
        largest: game.largestGroups(),
        // 動かせる手。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : game.moves().map(m => ({ ...m })),
        // 同じ局面の繰り返しを避けるための、最後に駒が取られてからの局面の印
        recent: over ? [] : game.recentHashes(),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove, captured: [...game.lastMove.captured] } : null,
        repeat: game.repeats.get(game.hashes.at(-1)) ?? 1,     // 今の局面が何回目か（3回で引き分け）
        winner: game.winner,
        winReason: game.winReason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
