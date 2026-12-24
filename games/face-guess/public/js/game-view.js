/**
 * プレイヤーから見てよい情報だけを集めたビュー
 * 相手の顔（secrets）とシードは、終わるまで入れない。質問と答え・残りの候補は、全員に見える
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const end = game.phase === 'end';
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        lastChance: game.solved !== null && !end,
        faces: game.faces.map(f => ({ ...f })),
        boards: [0, 1].map(s => ({ alive: game.candidates(s), asked: game.asked[s].map(a => a.q) })),
        mine: seat === 0 || seat === 1 ? game.secrets[seat] : null,
        secrets: end ? [...game.secrets] : null,
        winner: game.winner,
        last: game.last ? { ...game.last } : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        logs: game.logs.slice(since),
        logCount: game.logs.length
    };
}
