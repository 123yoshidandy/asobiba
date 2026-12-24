/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * ほかの人の手札・山札の中身・選んでいる最中の2枚・シードは入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { scoresOf, majorities } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const piles = game.players.map(p => p.taken);
    const scores = game.scores ?? scoresOf(piles);
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        line: [...game.line],
        hand: seat === null || seat === undefined ? [] : [...game.players[seat].hand],
        kept: seat === null || seat === undefined ? null : game.players[seat].kept && [...game.players[seat].kept],
        deckCount: game.deck.length,
        finalLeft: game.finalLeft,
        last: game.last ? structuredClone(game.last) : null,
        winners: [...game.winners],
        majors: majorities(piles),
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, taken: [...p.taken], handCount: p.hand.length, chosen: Boolean(p.kept), score: scores[p.id]
        })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
