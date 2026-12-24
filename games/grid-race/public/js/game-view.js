/**
 * プレイヤーから見たビュー（JSON にできる形）
 * 隠す情報はない。コースの種は入れない（コースの形そのものを入れる）
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        track: { w: game.track.w, h: game.track.h, rows: [...game.track.rows] },
        cars: structuredClone(game.cars),
        current: game.current,
        firstSeat: game.firstSeat,
        round: game.round,
        phase: game.phase,
        ply: game.ply,
        // 手番の人の9通り。2人以上で1台を使うときは、どの席のビューでも手番の人の分を入れる
        legal: game.legal(game.current),
        myTurn: !over && seat !== null && seat !== undefined && game.current === seat,
        lastMove: structuredClone(game.lastMove),
        winners: [...game.winners],
        reason: game.reason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: structuredClone(game.events)
    };
}
