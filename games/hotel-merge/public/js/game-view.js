/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 山札・シード・ほかの人の手札は入れない。「株とお金が見えない」設定では、終局までほかの人の分も入れない
 */

import { sizesOf } from './hotel.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const hidden = game.options.open === 'off' && game.phase !== 'end';
    const pending = game.pending && {
        cell: game.pending.cell, choices: [...(game.pending.choices ?? [])], survivor: game.pending.survivor ?? null,
        current: game.pending.current ?? null, sizes: [...(game.pending.sizes ?? [])]
    };
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        turns: game.turns,
        open: game.options.open,
        actors: game.actors(),
        grid: [...game.grid],
        sizes: sizesOf(game.grid),
        bank: [...game.bank],
        bagCount: game.bag.length,
        pending,
        hand: seat === null || seat === undefined ? [] : [...game.players[seat].hand].sort((a, b) => a - b),
        winners: [...game.winners],
        last: game.last ? { ...game.last } : null,
        players: game.players.map(p => {
            const secret = hidden && p.id !== seat;
            return { id: p.id, name: p.name, isCPU: p.isCPU, total: p.total, final: p.final ? { ...p.final } : null, cash: secret ? null : p.cash, shares: secret ? null : [...p.shares] };
        }),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
