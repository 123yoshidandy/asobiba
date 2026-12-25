/**
 * 見る人ごとの見え方
 * バックギャモンには隠す情報がない。通る手は、画面が rules.js で同じ盤から計算する（ダイスと盤はビューにある）
 * seat が null なら観戦者
 */

import { pipCount, BAR, OFF } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    return {
        seat,
        current: game.current,
        phase: s.phase,
        turn: s.turn,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU,
            score: game.score[p.id],
            pips: pipCount(s.board[p.id]),
            bar: s.board[p.id][BAR],
            off: s.board[p.id][OFF]
        })),
        board: s.board.map(part => part.slice()),
        dice: s.dice ? s.dice.slice() : null,
        cube: { ...s.cube },
        crawford: s.crawford,
        canDouble: seat !== null && game.canDouble(seat),
        result: s.result ? { ...s.result } : null,
        gameNo: game.gameNo,
        // 番の数と直前の番（終局のあとの見返し）
        turnNo: game.turnCount,
        lastTurn: game.lastTurn ? structuredClone(game.lastTurn) : null,
        // シードは入れない（そこから先のダイスの目が分かってしまうため）
        options: { matchLength: game.options.matchLength, cube: game.options.cube, short: game.options.short === true, ...(game.options.nardi ? { nardi: true } : {}), ...(game.options.acey ? { acey: true } : {}), ...(game.options.plakoto ? { plakoto: true } : {}) },
        over: game.isOver(),
        winner: game.winner,
        events: game.events.filter(e => e.seq > since).map(e => structuredClone(e)),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
