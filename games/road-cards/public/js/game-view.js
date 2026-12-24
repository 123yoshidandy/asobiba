/**
 * その席から見てよい情報だけのビュー。手札は本人の分だけで、ほかの人は枚数だけ。山札の中身は入れない
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        version: game.commands.length,
        phase: game.phase,
        turn: game.turn,
        goal: game.goal,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: game.hands[p.id].length })),
        cars: structuredClone(game.cars),
        hand: mine ? [...game.hands[seat]] : [],
        targets: mine && game.turn === seat ? game.hands[seat].map((_, i) => game.targetsOf(seat, i)) : [],
        drawCount: game.deck.length,
        reshuffled: game.reshuffled,
        last: game.last ? { ...game.last } : null,
        winners: [...game.winners],
        ...game.logView(since)
    };
}
