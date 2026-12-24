/**
 * プレイヤーから見たビュー（JSON にできる形）
 * よつぞろえに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { unusedPieces, winningCells } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    const legal = game.legal(game.current);
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        hand: game.hand,
        left: unusedPieces(game.board, game.hand),
        current: game.current,
        firstSeat: game.firstSeat,
        square: game.square,
        phase: game.phase,
        step: game.step(),
        ply: game.ply,
        // 手番の人の合法手。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        legal: { places: [...legal.places], pieces: [...legal.pieces] },
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        reason: game.reason,
        winCells: game.winCells ? [...game.winCells] : null,
        winTraits: game.winTraits ? [...game.winTraits] : null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}

// 渡された駒をここに置けばそろう、というときの知らせ（なければ空）
export function reachNotice(view) {
    if (view.over || view.step !== 'place' || view.hand === null || !view.myTurn) return '';
    return winningCells([...view.board], view.hand, view.square).length ? 'この駒で、そろえられる場所があります' : '';
}
