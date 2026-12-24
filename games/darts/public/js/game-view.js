/**
 * 見る人ごとの見え方
 * ダーツには隠れた情報がない（全員の得点・印・投げた位置が見える）。ただし、乱数のシード・操作の記録は入れない
 * seat が null なら観戦者
 */

import { CRICKET_TARGETS, DARTS_PER_TURN, usesMarks } from './game.js';

const copyThrow = (t) => ({ ...t, aim: { ...t.aim } });

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const { mode, start, doubleOut } = game.options;
    const players = game.players.map((p, i) => ({
        id: p.id, name: p.name, isCPU: p.isCPU,
        score: s.scores[i],
        thrown: s.thrown[i],
        average: Math.round(game.average(i) * 10) / 10,
        marks: usesMarks(mode) ? { ...s.marks[i] } : null
    }));
    return {
        seat,
        current: game.current,
        first: game.first,
        mode, start, doubleOut,
        round: Math.min(game.round, game.roundLimit),
        roundLimit: game.roundLimit,
        dartsPerTurn: DARTS_PER_TURN,
        targets: usesMarks(mode) ? CRICKET_TARGETS.slice() : null,
        // シャンハイの今のラウンドの数字
        ...(mode === 'shanghai' ? { target: Math.min(game.round, game.roundLimit) } : {}),
        players,
        turn: { seat: s.turn.seat, throws: s.turn.throws.map(copyThrow), startScore: s.turn.startScore, bust: s.turn.bust },
        previousTurn: s.previousTurn ? { seat: s.previousTurn.seat, throws: s.previousTurn.throws.map(copyThrow), bust: s.previousTurn.bust } : null,
        over: game.isOver(),
        winners: game.winners.slice(),
        result: s.result ? { reason: s.result.reason, winners: s.result.winners.slice() } : null,
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
