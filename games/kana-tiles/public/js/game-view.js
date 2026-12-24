/**
 * プレイヤーから見てよい情報だけを集めたビュー
 * ほかの人の手元は枚数だけ。山の並びを決めるシードは入れない
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const end = game.phase === 'end';
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        board: [...game.board],
        rack: game.players[seat] ? [...game.racks[seat]] : [],
        counts: game.racks.map((r) => r.length),
        scores: [...game.scores],
        bag: game.bag.length,
        hands: end ? game.racks.map((r) => [...r]) : null,
        winners: game.winners ? [...game.winners] : null,
        last: game.last ? structuredClone(game.last) : null,
        players: game.players.map((p) => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        logs: game.logs.slice(since),
        logCount: game.logs.length
    };
}
