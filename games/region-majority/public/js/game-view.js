/**
 * 見る人ごとの見え方。盤・点・表の札は全員に見せる。山札の並びとシード・操作の記録は入れない
 */
import { ROUNDS, ROUNDS_PER_PERIOD } from './game.js';
import { cloneBoard } from './rules.js';

const RECENT_EVENTS = 16;

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const events = since > 0 ? game.events.filter(e => e.seq > since).slice(-RECENT_EVENTS) : game.events;
    return {
        seat,
        current: game.current,
        round: s.round,
        rounds: ROUNDS,
        perPeriod: ROUNDS_PER_PERIOD,
        order: [...s.order],
        market: s.market.map(m => ({ ...m })),
        board: cloneBoard(s),
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        over: game.isOver(),
        winners: s.result ? [...s.result.winners] : null,
        events: events.map(e => structuredClone(e)),
        eventSeq: game.eventSeq
    };
}
