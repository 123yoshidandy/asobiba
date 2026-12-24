/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 山札の順・シード・ほかの人の手札と今の番の選択は入れない。位置・ギア・エンジンの熱は全員に見える
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const me = seat === null || seat === undefined ? null : game.players[seat];
    return {
        you: seat ?? null,
        phase: game.phase,
        turns: game.turns,
        turn: game.actors()[0] ?? game.order[0],
        actors: game.actors(),
        course: game.options.course,
        laps: Number(game.options.laps),
        goal: game.goal,
        order: [...game.order],
        hand: me ? [...me.hand].sort((a, b) => a - b) : [],
        plan: me?.plan ? { gear: me.plan.gear, cards: [...me.plan.cards] } : null,
        winners: [...game.winners],
        last: game.last ? structuredClone(game.last) : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, gear: p.gear, engine: p.engine, progress: p.progress, ready: !!p.plan })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
