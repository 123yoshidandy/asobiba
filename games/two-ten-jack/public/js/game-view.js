/**
 * その席から見てよい情報だけのビュー
 * 手札は本人の分だけ。山札は枚数だけ。取った札の点のある札は、場に出て見えたものなので全員が見られる
 */

import { pointsOf, sumPoints } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        version: game.commands.length,
        phase: game.phase,
        target: game.options.target,
        deal: game.deal_,
        dealer: game.dealer,
        turn: game.turn,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: game.hands[p.id].length })),
        hand: mine ? [...game.hands[seat]] : [],
        legal: mine ? game.legal(seat) : [],
        stock: game.stock.length,
        taken: game.taken.map(cards => cards.filter(c => pointsOf(c))),
        dealPoints: game.taken.map(sumPoints),
        scores: [...game.scores],
        played: [...game.played],
        trick: structuredClone(game.trick),
        lastTrick: structuredClone(game.lastTrick),
        history: structuredClone(game.history),
        winners: [...game.winners],
        ...game.logView(since)
    };
}
