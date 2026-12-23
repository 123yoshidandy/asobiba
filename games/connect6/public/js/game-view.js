/**
 * プレイヤーから見たビュー（JSON にできる形）
 * コネクト6に隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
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
        ply: game.ply,
        // 今の手番で置く石の数（最初の1回は1個、そのあとは2個）
        need: game.need(),
        pieces: game.pieces(),
        // スワップ：有効か、いま入れ替えを選べるか、入れ替えたか（入れ替えたときの手番の数も）
        swap: Boolean(game.options.swap),
        canSwap: game.canSwap(),
        swapped: game.swapped,
        swapAt: game.swapAt,
        myTurn,
        lastMove: game.lastMove ? structuredClone(game.lastMove) : null,
        winner: game.winner,
        winReason: game.winReason,
        winLine: game.winLine ? [...game.winLine] : null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
