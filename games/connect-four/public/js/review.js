/**
 * 終局のあとの手順の見直し（1手ずつ）。ビューの出来事から盤を組み直すだけで、対局・保存・記録には触れない
 * オンラインでも、届いたビューだけで作れる
 */

import { colorFor, popColumn } from './rules.js';

// 打った順の手。出来事がそろっていなければ null（見直しを出さない）
export function reviewMoves(view) {
    const moves = view.events.filter(e => e.type === 'drop' || e.type === 'pop');
    return view.over && moves.length > 0 && moves.length === view.ply ? moves : null;
}

// index 手目まで打ったところを見せるビュー（最後まで打ったら、元のビュー）
export function reviewView(view, index) {
    const moves = reviewMoves(view);
    if (!moves || index === null || index >= moves.length) return view;
    let board = view.board.map(() => 0);
    moves.slice(0, index).forEach(({ type, seat, col, sq }) => {
        if (type === 'pop') board = popColumn(board, col);
        else board[sq] = colorFor(seat, view.redSeat ?? 0, view.three);
    });
    const last = moves[index - 1];
    return { ...view, board, lastMove: last ? { seat: last.seat, col: last.col, row: last.row ?? null, sq: last.sq ?? null } : null, winLine: null };
}
