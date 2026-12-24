/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 役は、本人の分と、狼には仲間の分だけ。占いと護衛の結果は、本人の分だけ。夜の選び先と、そろう前の票は、本人の分だけ
 * 観戦者（seat が null）には、終わるまで公開の出来事だけ。全員の役は、終わってから入れる。シードは入れない
 */

import { ROLE_COUNTS } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const me = seat === null || seat === undefined ? null : game.players[seat] ?? null;
    const over = game.isOver();
    const actors = game.actors();
    const myTurn = !!me && actors.includes(me.id);
    const wolf = me?.role === 'wolf';
    return {
        you: me ? me.id : null,
        phase: game.phase,
        day: game.day,
        round: game.round,
        // 夜の操作は役に関係なく全員がするので、残っている席を出しても役は分からない
        actors,
        myTurn,
        targets: myTurn && game.phase !== 'talk' ? game.targets(me.id) : [],
        myPick: me && game.picks[me.id] !== undefined ? game.picks[me.id] : null,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, alive: p.alive, left: p.left && { ...p.left },
            role: over || p === me || (wolf && p.role === 'wolf') ? p.role : null
        })),
        counts: { ...ROLE_COUNTS[game.players.length] },
        role: me?.role ?? null,
        seen: me?.role === 'seer' ? game.seen.filter(s => s.seat === me.id).map(({ day, target, wolf: found }) => ({ day, target, wolf: found })) : [],
        guards: me?.role === 'knight' ? game.guards.filter(g => g.seat === me.id).map(({ day, target }) => ({ day, target })) : [],
        events: structuredClone(game.events),
        winner: game.winner,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
