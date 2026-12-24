/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 手札は本人の分だけ。見せた札は、見せた人と見せられた人のビューにだけ入れる。事件の答えと全員の手札は、終わってから。シードは入れない
 */

import { movesFrom } from './cards.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const me = seat === null || seat === undefined ? null : game.players[seat] ?? null;
    const over = game.isOver();
    const actors = game.actors();
    const myTurn = !!me && actors.includes(me.id);
    return {
        you: me ? me.id : null,
        phase: game.phase,
        turn: game.turn,
        turnNo: game.turnNo,
        actors,
        myTurn,
        moves: myTurn && game.phase === 'turn' ? movesFrom(me.room) : [],
        showable: me ? game.showable(me.id) : [],
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, out: p.out, room: p.room, count: p.hand.length,
            hand: over ? [...p.hand] : null
        })),
        hand: me ? [...me.hand] : [],
        events: game.events.map(e => {
            if (e.t !== 'ask') return { ...e };
            const known = me && (me.id === e.seat || me.id === e.shower);
            return { ...e, passed: [...e.passed], card: known ? e.card : null };
        }),
        solution: over ? [...game.solution] : null,
        winner: game.winner,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
