/**
 * プレイヤーに渡すビュー。盤の上はすべて見えている。シードは入れない
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        turns: game.turns,
        actors: game.actors(),
        pieces: game.pieces.map(p => ({ ...p })),
        scores: [...game.scores],
        winner: game.winner,
        last: game.last ? structuredClone(game.last) : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        logs: game.logs.slice(since),
        logCount: game.logs.length
    };
}
