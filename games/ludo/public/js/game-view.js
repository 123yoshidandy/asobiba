/**
 * 見る人ごとの見え方
 * ルドーには隠れた情報がない（盤も駒もサイコロの目も、全員に見える）。
 * ただし、シードと操作の記録は送らない（先のサイコロの目が分かってしまうため）
 * seat が null なら観戦者
 */

import { COLOR_NAMES, COLOR_MARKS, goalCount, ownerOf } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const over = game.isOver();
    const players = game.players.map(p => ({
        id: p.id, name: p.name, isCPU: p.isCPU,
        color: s.colors[p.id],
        colorName: COLOR_NAMES[s.colors[p.id]],
        mark: COLOR_MARKS[s.colors[p.id]],
        pieces: s.pieces[p.id].slice(),
        goal: goalCount(s, p.id)
    }));
    const moving = !over && s.phase === 'move' && s.current === seat;
    return {
        seat,
        current: game.current,
        first: game.first,
        phase: over ? 'end' : s.phase,
        dice: s.dice,
        sixes: s.sixes,
        tries: s.tries,
        players,
        // 自分が選べる駒（行き先つき）
        moves: moving ? game.moves().map(m => ({ piece: m.piece, from: m.from, to: m.to, captures: m.captures.length })) : [],
        options: { voidSixes: game.options.voidSixes, looseGoal: game.options.looseGoal, ...(s.teams ? { teams: true } : {}) },
        // チーム戦だけ：自分が今動かす駒の持ち主と、勝った組
        ...(s.teams ? { mover: seat === null ? null : ownerOf(s, seat), winners: game.winners } : {}),
        over,
        winner: game.winner,
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
