/**
 * その席から見てよい情報だけのビュー
 * 手札は本人の分だけ。山は枚数だけ。だれがロンできるかは、本人にしか分からないようにする
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    const claiming = game.phase === 'claim';
    return {
        you: mine ? seat : null,
        version: game.commands.length,
        phase: game.phase,
        round: game.round,
        rounds: Number(game.options.rounds),
        turn: claiming ? (mine && game.claims[0] === seat ? seat : null) : game.turn,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: game.hands[p.id].length })),
        hand: mine ? [...game.hands[seat]] : [],
        drawn: mine && game.phase === 'discard' && game.turn === seat ? game.drawn : null,
        canTsumo: mine && game.canTsumo(seat),
        wall: game.wall.length,
        rivers: game.rivers.map(r => [...r]),
        last: game.last ? { ...game.last } : null,
        result: structuredClone(game.result),
        ready: [...game.ready],
        scores: [...game.scores],
        history: structuredClone(game.history),
        winners: [...game.winners],
        ...game.logView(since)
    };
}
