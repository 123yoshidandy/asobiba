/**
 * プレイヤーから見るビュー（JSON にできる形）
 * 2面も持ち駒も全員に見える。CPU の判断の揺れに使うシードは入れない
 */

import { SEATS, teamOf } from './game.js';
import { DROP_TYPES, sqOf } from './rules.js';

// 対戦の途中（since が正）に送る出来事の数。1回の操作で起きる出来事（最大14件）より多くする
export const RECENT_EVENTS = 16;

// toArray の添え字（0 が a8）
export const indexOf = (name) => {
    const sq = sqOf(name);
    return (7 - (sq >> 4)) * 8 + (sq & 7);
};

export function createGameView(game, seat, { since = 0 } = {}) {
    const events = since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events;
    return {
        you: seat,
        turn: game.isOver() ? null : game.turn,
        phase: game.phase,
        moveCount: game.moveCount,
        maxMoves: game.maxMoves,
        winnerTeam: game.winnerTeam,
        winners: game.winners,
        reason: game.reason,
        endBoard: game.endBoard,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, team: teamOf(p.id), board: SEATS[p.id].board, color: SEATS[p.id].color, waits: game.waits[p.id] })),
        boards: game.boards.map((pos, i) => ({
            cells: pos.toArray(),
            turn: pos.turn,
            check: pos.inCheck() ? pos.toArray().indexOf(pos.turn === 0 ? 'K' : 'k') : null,
            last: game.lastMoves[i] ? { from: game.lastMoves[i].from && indexOf(game.lastMoves[i].from), to: indexOf(game.lastMoves[i].to) } : null,
            // 持ち駒：色ごとの [ポーン, ナイト, ビショップ, ルーク, クイーン] の枚数
            pockets: pos.pocket.map(counts => DROP_TYPES.map(type => counts[type]))
        })),
        legal: seat === null ? [] : game.legalFor(seat),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: game.logTotal,
        events: events.map(event => structuredClone(event))
    };
}
