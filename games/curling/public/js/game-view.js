/**
 * 見る人ごとの見え方
 * カーリングには隠れた情報も、先の乱数もない（石の動きは、投げ方から決まる決定的な計算）。
 * 全員に、盤面（石の位置）・点・エンド・ハンマー・出来事を送る。シード・操作の記録は入れない
 * seat が null なら観戦者
 */
import { ENDS, MAX_ENDS } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    return {
        seat,
        current: game.current,
        end: s.end,
        ends: ENDS,
        maxEnds: MAX_ENDS,
        first: s.first,
        hammer: game.hammer,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU,
            stonesLeft: game.stonesLeft(p.id),
            total: s.totals[p.id]
        })),
        stones: s.stones.map(st => ({ id: st.id, seat: st.seat, x: st.x, y: st.y })),
        nextId: s.nextId,
        scores: s.scores.map(row => [...row]),
        over: game.isOver(),
        winners: s.result ? [...s.result.winners] : null,
        winner: game.winner,
        events: game.events.filter(e => e.seq > since).map(e => structuredClone(e)),
        eventSeq: game.eventSeq,
        ...(game.mode === 'doubles' ? { mode: game.mode, choosing: game.choosing, powerPlays: [...s.powerPlays] } : {}),
        lastError: game.lastError
    };
}
