/** 見る人ごとの見え方。隠す情報はないので、全員に同じ盤を送る（シード・操作の記録は入れない） */
import { COMMAND_FIELDS } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    return {
        seat,
        current: game.current,
        phase: s.phase,
        round: s.round,
        sun: game.sun,
        first: s.first,
        trees: s.trees.map(t => (t ? { ...t } : null)),
        used: [...s.used],
        players: game.players.map(p => {
            const me = s.seats[p.id];
            return { id: p.id, name: p.name, isCPU: p.isCPU, light: me.light, points: me.points, store: [...me.store], avail: [...me.avail], prices: [0, 1, 2, 3].map(size => game.priceOf(p.id, size)) };
        }),
        tokens: s.tokens.map(stack => stack[0] ?? null),
        actions: seat !== null && seat === game.current && COMMAND_FIELDS ? game.legalActions() : [],
        over: game.isOver(),
        winners: s.result ? [...s.result.winners] : null,
        scores: s.result ? [...s.result.scores] : null,
        events: game.events.filter(e => e.seq > since).map(e => structuredClone(e)),
        eventSeq: game.eventSeq
    };
}
