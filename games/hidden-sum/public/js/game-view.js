/**
 * 見る人ごとの見え方
 * 自分の札と中央の札、山の並びは入れない。ほかの人の札は見える。観戦の人には、だれの札も見せない（席の人に教えられないように）
 */
export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    return {
        seat,
        current: game.current,
        round: s.round,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, lives: s.lives[p.id],
            card: seat !== null && seat !== p.id && s.hands[p.id] !== null ? s.hands[p.id] : null
        })),
        bids: s.bids.map(b => ({ ...b })),
        used: [...s.discard].map(String).sort(),
        over: game.isOver(),
        winners: s.result ? [...s.result.winners] : null,
        events: game.events.filter(e => e.seq > since).map(e => structuredClone(e)),
        eventSeq: game.eventSeq
    };
}
