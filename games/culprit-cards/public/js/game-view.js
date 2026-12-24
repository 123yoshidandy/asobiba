/**
 * その席から見てよい情報だけのビュー
 * - 手札は本人の分だけ。ほかの人は枚数だけ。どの札が配られたかも入れない（終わったあとは全員の手札を見せる）
 * - 見た手札・夜回りの結果・受け渡した札は、その本人の出来事（mine）にだけ入れる
 * - 選んだ札は、そろうまで誰にも入れない（済んだかどうかだけ）
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    const over = game.phase === 'end';
    const pending = game.pending;
    return {
        you: mine ? seat : null,
        version: game.commands.length,
        phase: game.phase,
        turn: game.turn,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: game.hands[p.id].length })),
        hand: mine ? [...game.hands[seat]] : [],
        playable: mine ? game.hands[seat].map((_, i) => game.playable(seat, i)) : [],
        targets: mine ? game.hands[seat].map((_, i) => (game.playable(seat, i) ? game.targetsOf(seat, i) : null)) : [],
        table: game.table.map(cards => [...cards]),
        accomplices: [...game.accomplices],
        pending: pending ? {
            type: pending.type, actor: pending.actor, target: pending.target ?? null,
            waiting: [...pending.waiting], done: pending.waiting.filter(s => pending.picks[s] !== undefined)
        } : null,
        events: game.events.map(({ priv, ...event }) => ({ ...structuredClone(event), mine: mine && priv[seat] ? structuredClone(priv[seat]) : null })),
        result: game.result ? { ...game.result } : null,
        reveal: over ? game.hands.map(h => [...h]) : null,
        winners: [...game.winners],
        ...game.logView(since)
    };
}
