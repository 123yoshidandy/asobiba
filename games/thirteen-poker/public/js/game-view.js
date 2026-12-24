/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * シードとほかの人の手札は入れない。並べている局は、自分の分だけ。全員がそろったら、結果として開く
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: seat ?? null,
        phase: game.phase,
        round: game.round,
        rounds: Number(game.options.rounds),
        bonus: game.options.bonus,
        actors: game.actors(),
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, score: p.score, done: !game.actors().includes(p.id) })),
        hand: mine && game.phase === 'set' ? [...game.hands[seat]] : [],
        mine: mine && game.phase === 'set' && game.rows[seat] ? game.rows[seat].map(row => [...row]) : null,
        result: game.phase !== 'set' && game.result ? structuredClone(game.result) : null,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
