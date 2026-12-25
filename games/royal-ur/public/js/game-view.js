/**
 * 見る人ごとの見え方
 * 隠れた情報はない（盤も駒も賽の目も、全員に見える）。
 * ただし、シードと操作の記録は送らない（先の賽の目が分かってしまうため）
 * seat が null なら観戦者
 */

import { doneCount, reserveCount } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const over = game.isOver();
    const players = game.players.map(p => ({
        id: p.id, name: p.name, isCPU: p.isCPU,
        pieces: s.pieces[p.id].slice(),
        done: doneCount(s, p.id),
        reserve: reserveCount(s, p.id)
    }));
    const moving = !over && s.phase === 'move' && s.current === seat;
    return {
        seat,
        current: game.current,
        first: game.first,
        phase: over ? 'end' : s.phase,
        roll: s.roll,
        dice: s.dice ? s.dice.slice() : null,
        players,
        // 自分が選べる手
        moves: moving ? game.moves() : [],
        options: { pieces: game.options.pieces },
        over,
        winner: game.winner,
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        commandCount: game.commands.length,
        lastError: game.lastError
    };
}
