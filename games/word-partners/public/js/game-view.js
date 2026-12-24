/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 札の色は自分の分だけ。相手の色とシードは入れない（終局したら両方を見せる）
 * seat が null のビュー（観戦・端末を渡している間）には、どちらの色も入れない
 */

export function createGameView(game, seat) {
    const over = game.phase === 'end';
    return {
        you: seat ?? null,
        phase: game.phase,
        giver: game.giver,
        actors: game.actors(),
        words: [...game.words],
        found: [...game.found],
        neutral: game.neutral.map(row => [...row]),
        key: seat === null || seat === undefined ? null : [...game.keys[seat]],
        keys: over ? game.keys.map(row => [...row]) : null,
        tokens: game.tokens,
        used: game.used,
        count: game.foundCount(),
        clue: game.clue ? { ...game.clue } : null,
        history: structuredClone(game.history),
        result: game.result,
        winners: [...game.winners],
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU }))
    };
}
