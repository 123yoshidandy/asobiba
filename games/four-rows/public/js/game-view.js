/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 用紙と振った目は全員に見える。そろう前の白の選択は、本人の分だけ（ほかの人には「選んだ」かも入れない）。シードは入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { totalScore } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        turns: game.turns,
        dice: game.dice ? structuredClone(game.dice) : null,
        locked: [...game.locked],
        moves: seat === null || seat === undefined ? [] : game.moves(seat),
        mine: seat !== null && seat !== undefined && game.pending[seat] ? { ...game.pending[seat] } : null,
        last: game.last ? structuredClone(game.last) : null,
        winners: [...game.winners],
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, rows: structuredClone(p.rows), penalty: p.penalty, score: totalScore(p) })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
