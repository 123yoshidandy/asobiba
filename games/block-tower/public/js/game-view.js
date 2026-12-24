/**
 * プレイヤーに送るビュー（JSON にできる形）。塔は全員に見えるので、隠すのはシード（手元のぶれと次の積み木のずれ）だけ
 */

import { cloneTower } from './tower.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        tower: cloneTower(game.tower),
        held: game.held ? { grip: game.held.grip } : null,
        pulls: game.pulls,
        loser: game.loser,
        winners: [...game.winners],
        last: game.last ? { ...game.last } : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, pulls: p.pulls })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
