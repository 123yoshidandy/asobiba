/**
 * 見る人ごとの見え方。隠す情報はないので、全員に盤面と打ちの出来事を送る（シード・操作の記録は入れない）
 */
export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    return {
        seat,
        current: game.current,
        coins: s.coins.map(c => ({ ...c })),
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, color: game.colorOf(p.id), left: game.left(game.colorOf(p.id)), due: s.due[p.id] })),
        pending: s.pending,
        queenBy: s.queenBy,
        over: game.isOver(),
        winners: s.result ? [...s.result.winners] : null,
        events: game.events.filter(e => e.seq > since).map(e => structuredClone(e)),
        eventSeq: game.eventSeq
    };
}
