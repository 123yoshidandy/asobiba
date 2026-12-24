/**
 * その席から見てよい情報だけのビュー
 * 手札は本人の分だけ。宣言は、全員がそろうまで本人の分だけを入れる（ほかの人は、済んだかどうかだけ）
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    const open = game.phase !== 'bid';
    return {
        you: mine ? seat : null,
        version: game.commands.length,
        phase: game.phase,
        round: game.round,
        leader: game.leader,
        turn: game.turn,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: game.hands[p.id].length })),
        hand: mine ? [...game.hands[seat]] : [],
        legal: mine ? game.legal(seat) : [],
        bids: game.bids.map((b, i) => (open || (mine && i === seat) ? b : null)),
        bidDone: game.bids.map(b => b !== null),
        won: [...game.won],
        scores: [...game.scores],
        played: [...game.played],
        trick: structuredClone(game.trick),
        lastTrick: structuredClone(game.lastTrick),
        history: structuredClone(game.history),
        winners: [...game.winners],
        ...game.logView(since)
    };
}
