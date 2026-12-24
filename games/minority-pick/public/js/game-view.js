/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 開く前の答えは、本人の分だけ。先の問い・シードは入れない。ほかの人は「選んだかどうか」だけ
 */

import { QUESTIONS } from './questions.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const [text, a, b] = QUESTIONS[game.question];
    const open = game.phase !== 'choose';
    return {
        you: seat ?? null,
        phase: game.phase,
        actors: game.actors(),
        round: game.round,
        rounds: game.rounds,
        stake: open ? game.history.at(-1).points : game.stake,
        question: { text, a, b },
        chosen: game.picks.map(p => p !== null),
        myPick: seat === null || seat === undefined ? null : game.picks[seat] ?? null,
        result: open ? structuredClone(game.history.at(-1)) : null,
        winners: [...game.winners],
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, total: p.total })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
