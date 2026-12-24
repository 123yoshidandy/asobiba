/**
 * プレイヤーに送るビュー（JSON にできる形）。盤もお金も全員に見えるゲームなので、隠すのはシードとくじの順だけ
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        round: game.round,
        rounds: Number(game.options.rounds),
        actors: game.actors(),
        owner: [...game.owner],
        houses: [...game.houses],
        rents: game.owner.map((_, i) => game.rent(i)),
        offered: game.offered,
        offer: game.offer ? { ...game.offer } : null,
        owe: game.debt ? game.debt.reduce((sum, item) => sum + item.amount, 0) : 0,
        dice: game.dice ? [...game.dice] : null,
        winners: [...game.winners],
        last: game.last ? { ...game.last } : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, cash: p.cash, at: p.at, skip: p.skip, broke: p.broke, total: p.total, worth: game.worth(p.id) })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
