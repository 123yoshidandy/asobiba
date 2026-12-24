/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 袋の中身とシードは入れない。園・柵の本数・市場は、全員に見える情報
 */

import { scoreOf } from './zoo.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        round: game.round,
        rounds: game.rounds,
        bagCount: game.bag.length,
        market: game.market.map(t => ({ ...t })),
        winners: [...game.winners],
        last: game.last ? { ...game.last } : null,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, total: p.total, fences: p.fences,
            grid: p.grid.map(c => (c ? { ...c } : null)), score: scoreOf(p.grid)
        })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
