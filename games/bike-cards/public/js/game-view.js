/**
 * その席から見てよい情報だけのビュー
 * 手札と山の中身は本人の分だけ。ほかの人が選んだ札は、全員がそろって走り出すまで入れない
 */

import { RIDERS, valueOf, byFront } from './game.js';

const sorted = (cards) => [...cards].sort((a, b) => valueOf(a) - valueOf(b));

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        version: game.commands.length,
        phase: game.phase,
        round: game.round,
        course: game.options.course,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        riders: [...game.riders].sort(byFront).map(r => ({ ...r })),
        hand: mine && game.phase === 'choose' ? structuredClone(game.hands[seat]) : null,
        // 自分の山に残っている札（順番は分からないように並べ直す）
        deck: mine ? Object.fromEntries(RIDERS.map(t => [t, sorted([...game.decks[seat][t].draw, ...game.decks[seat][t].recycle])])) : null,
        chosen: mine && game.chosen[seat] ? { ...game.chosen[seat] } : null,
        done: game.chosen.map(Boolean),
        lastRound: structuredClone(game.lastRound),
        winners: [...game.winners],
        ...game.logView(since)
    };
}
