/**
 * 見る人ごとの見え方
 * ミニゴルフには隠れた情報がない（コースも、全員のボールも、打った軌道も、全員に見える）。
 * ただし、シードと操作の記録は送らない（記録の再現はサーバーだけが行う）
 * seat が null なら観戦者
 */

import { HOLES } from './courses.js';
import { COLOR_NAMES, MARKS, MAX_STROKES } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const over = game.isOver();
    const def = HOLES[s.hole];
    const players = game.players.map(p => ({
        id: p.id, name: p.name, isCPU: p.isCPU,
        color: p.id,
        colorName: COLOR_NAMES[p.id],
        mark: MARKS[p.id],
        ball: { x: s.balls[p.id].x, y: s.balls[p.id].y },
        strokes: s.strokes[p.id],
        holed: s.holed[p.id],
        scores: s.scores[p.id].slice(),
        total: game.total(p.id)
    }));
    return {
        seat,
        current: game.current,
        first: game.first,
        hole: s.hole,
        holeName: def.name,
        par: def.par,
        order: s.order.slice(),
        clock: s.clock,
        maxStrokes: MAX_STROKES,
        players,
        over,
        winners: game.winners.slice(),
        totals: s.result ? s.result.totals.slice() : null,
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
