/**
 * プレイヤーから見たビュー（JSON にできる形）
 * - 隠す情報は、ほかの人が今選んでいる向き。全員がそろうまでは「選んだかどうか」だけを入れる
 * - 自分が選んだ向き（yourDir）は、本人のビューにだけ入る
 * - 種と操作の記録は入れない（障害物は、形そのものを入れる）
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined && game.players[seat];
    return {
        you: mine ? seat : null,
        yourDir: mine ? game.choices[seat] : null,
        n: game.n,
        walls: [...game.walls],
        players: game.players.map((p, i) => ({
            id: p.id, name: p.name, isCPU: p.isCPU, wins: game.wins[i],
            alive: game.riders[i].alive, dir: game.riders[i].dir, path: [...game.riders[i].path],
            decided: game.choices[i] !== null
        })),
        target: game.options.wins,
        round: game.round,
        turn: game.turn,
        ply: game.ply,
        phase: game.phase,
        winners: [...game.winners],
        lastRound: structuredClone(game.lastRound),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length
    };
}
