/** 見る人ごとの見え方。隠す情報はないので、全員に同じ盤を送る（シード・操作の記録は入れない） */
export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    return {
        seat,
        current: game.current,
        size: game.options.size,
        owner: [...s.owner],
        last: s.last,
        path: s.path ? [...s.path] : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, color: game.colorOf(p.id) })),
        canSwap: seat !== null && game.canSwap(seat),
        over: game.isOver(),
        winners: s.result ? [...s.result.winners] : null,
        events: game.events.filter(e => e.seq > since).map(e => structuredClone(e)),
        eventSeq: game.eventSeq
    };
}
