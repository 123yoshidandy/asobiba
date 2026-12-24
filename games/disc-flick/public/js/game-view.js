/**
 * 見る人ごとの見え方
 * 隠れた情報も、先の乱数もない。全員に、盤面・点・回・出来事を送る（シード・操作の記録は入れない）
 * seat が null なら観戦者
 */
import { tally } from './physics.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    return {
        seat,
        current: game.current,
        round: s.round,
        target: game.options.target,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, discsLeft: game.discsLeft(p.id), total: s.totals[p.id] })),
        discs: s.discs.map(d => ({ id: d.id, seat: d.seat, x: d.x, y: d.y })),
        holes: [...s.holes],
        boardPoints: tally(s.discs, s.holes),
        nextId: s.nextId,
        history: s.history.map(h => ({ points: [...h.points], gain: [...h.gain] })),
        over: game.isOver(),
        winners: s.result ? [...s.result.winners] : null,
        winner: game.winner,
        events: game.events.filter(e => e.seq > since).map(e => structuredClone(e)),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
