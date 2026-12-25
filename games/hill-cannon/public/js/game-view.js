/**
 * 見る人ごとの見え方。地形・体力・今の回の風は全員に見せる。シード（先の風が分かる）と操作の記録は入れない
 */
import { MAX_ROUNDS } from './game.js';

const RECENT_EVENTS = 16;

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const events = since > 0 ? game.events.filter(e => e.seq > since).slice(-RECENT_EVENTS) : game.events;
    return {
        seat,
        current: game.current,
        round: s.round,
        maxRounds: MAX_ROUNDS,
        wind: game.wind,
        heights: [...s.heights],
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, ...s.tanks[p.id] })),
        over: game.isOver(),
        winners: s.result ? [...s.result.winners] : null,
        events: events.map(e => structuredClone(e)),
        eventSeq: game.eventSeq
    };
}
