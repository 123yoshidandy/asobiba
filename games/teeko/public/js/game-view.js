/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ティーコに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { MAX_MOVE_TURNS } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    const legal = game.legal(game.current);
    const counts = [0, 1].map(s => game.countsOf(s));
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        hands: [...game.hand],
        on: counts.map(c => c.on),
        totals: counts.map(c => c.total),
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        phase: game.phase,
        step: game.step(),      // place（置く）・move（動かす）。終わったら null
        ply: game.ply,
        // 引き分けまでの目安（動かす段階だけ）：今の局面が何回目か（3回で引き分け）と、打ち切りまでの残りの番
        repeat: game.phase === 'move' ? game.seen.get(`${game.board.join('')}|${game.current}`) ?? 0 : 0,
        movesLeft: game.phase === 'move' ? MAX_MOVE_TURNS - game.moveTurns : null,
        // 手番の人の合法手（画面で光らせる）。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        legal: { place: legal.place.map(m => ({ ...m })), moves: legal.moves.map(m => ({ ...m })) },
        // 勝ちの並び（終わったあと、画面で金の線を引く）
        winCells: [...game.winCells],
        winKind: game.winKind,
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        reason: game.reason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
