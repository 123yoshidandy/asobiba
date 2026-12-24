/**
 * 見る人ごとの見え方
 * 海戦ゲームには隠れた情報がある。見る人に見せるのは次のものだけ：
 *   - 自分の海：自分の艦の位置と、撃ち込まれた結果
 *   - 相手の海：自分が撃った結果と、沈めた艦（位置つき）。ゲームが終わったら、相手の艦の位置もすべて
 * 相手の艦の位置は、撃沈まで（か終了まで）送らない。シード・操作の記録も入れない
 * seat が null なら観戦者（どちらの海も見えない）
 * 艦が動ける遊び方では、自分の番に動かせる手（mine.moves）を付ける。相手には、動いたという出来事だけが届く
 */

import { FLEET, isSunk, shipsLeft, shotsFired, knowledge, shipMoves, other } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const over = game.isOver();
    const players = game.players.map(p => ({
        id: p.id, name: p.name, isCPU: p.isCPU,
        placed: !!s.fleets[p.id],
        shipsLeft: shipsLeft(s, p.id),
        shots: shotsFired(s, p.id)
    }));
    let mine = null;
    let theirs = null;
    if (seat !== null) {
        mine = {
            ships: s.fleets[seat]
                ? s.fleets[seat].map((ship, i) => ({ ...ship, hits: s.hits[seat][i], sunk: isSunk(s, seat, i) }))
                : null,
            incoming: s.incoming[seat].slice(),
            ...(s.mobile ? { moves: shipMoves(s, seat) } : {})
        };
        theirs = {
            ...knowledge(s, seat),
            // 終わったら、相手の艦の位置を見せる
            fleet: over && s.fleets[other(seat)] ? s.fleets[other(seat)].map(ship => ({ ...ship })) : null
        };
    }
    return {
        seat,
        current: game.current,
        first: game.first,
        phase: over ? 'end' : s.phase,
        fleet: FLEET.map(f => ({ ...f })),
        players,
        mine,
        theirs,
        options: { chain: game.options.chain, ...(game.options.salvo && { salvo: true }), ...(game.options.mobile && { mobile: true }) },
        over,
        winner: game.winner,
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
