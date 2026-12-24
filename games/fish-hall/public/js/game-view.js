/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 山札の順・シード・先の流行（次の回より後）は入れない。水そう・お金・えさ・市場は全員に見える
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        left: game.left,
        done: game.done,
        actors: game.actors(),
        round: game.round,
        theme: game.themes[game.round - 1],
        nextTheme: game.themes[game.round] ?? null,
        market: [...game.market],
        winners: [...game.winners],
        last: game.last ? { ...game.last } : null,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, coins: p.coins, food: p.food, reputation: p.reputation,
            tanks: structuredClone(p.tanks), shown: p.shown ? { ...p.shown } : null
        })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
