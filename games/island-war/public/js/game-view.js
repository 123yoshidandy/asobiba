/**
 * プレイヤーに送るビュー（JSON にできる形）。地図も兵も全員に見えるので、隠すのはシード（これから振るさいころ）だけ
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        round: game.round,
        rounds: game.rounds,
        goal: game.goal,
        rule: game.options.rule,
        actors: game.actors(),
        owner: [...game.owner],
        armies: [...game.armies],
        reserve: game.reserve,
        battle: game.battle ? { ...game.battle, att: [...game.battle.att], def: [...game.battle.def], lost: [...game.battle.lost] } : null,
        pending: game.pending ? { ...game.pending } : null,
        winners: [...game.winners],
        reason: game.reason,
        last: game.last ? { ...game.last } : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, out: p.out, spots: game.countOf(p.id), army: game.armiesOf(p.id), income: game.income(p.id) })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
