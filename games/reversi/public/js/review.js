/**
 * ビューの出来事から作る表示（DOM に依存しない）。対局・保存・記録には触れない。オンラインでも、届いたビューだけで作れる
 * - 終局のあとの手順の見直し（1手ずつ）
 * - 相手が返した石と、パスの表示
 */

import { countStones, colorOf, other } from './rules.js';
import { threeCount } from './three.js';

// 打った順の手。出来事がそろっていなければ null（見直しを出さない）
export function reviewMoves(view) {
    const moves = view.events.filter(e => e.type === 'move');
    return view.over && moves.length > 0 && moves.length === view.ply ? moves : null;
}

// index 手目まで打ったところを見せるビュー（最後まで打ったら、元のビュー）。最後の盤から、手を逆にたどって戻す
export function reviewView(view, index) {
    const moves = reviewMoves(view);
    if (!moves || index === null || index >= moves.length) return view;
    const board = [...view.board];
    for (let i = moves.length - 1; i >= index; i--) {
        const { seat, sq, flips, from } = moves[i];
        board[sq] = 0;
        // 3人は返る前の色を出来事に持つ
        flips.forEach((f, k) => { board[f] = from ? from[k] : other(colorOf(seat, view.blackSeat ?? 0)); });
    }
    const last = moves[index - 1];
    // 番号の石の点は、そこまでの手の分だけ
    const scores = view.numbers ? moves.slice(0, index).reduce((sum, m) => { sum[m.seat] += m.gain; return sum; }, [0, 0]) : null;
    return { ...view, ...(scores ? { scores } : {}), board, counts: view.three ? threeCount(board) : countStones(board), lastMove: last ? { seat: last.seat, sq: last.sq, flips: [...last.flips] } : null };
}

// 自分が最後に打ったあとに、相手が返した石（パスで相手が続けて打ったときは、その分も）
export function rivalFlips(view) {
    const flips = new Set();
    if (view.you === null || view.over) return flips;
    for (let i = view.events.length - 1; i >= 0; i--) {
        const event = view.events[i];
        if (event.type !== 'move') continue;
        if (event.seat === view.you) break;
        event.flips.forEach(f => flips.add(f));
    }
    return flips;
}

// 直前の手のあとにパスした側（次の手まで）。なければ null
export function passedSeat(view) {
    if (view.over) return null;
    for (let i = view.events.length - 1; i >= 0; i--) {
        const event = view.events[i];
        if (event.type === 'move') break;
        if (event.type === 'pass') return event.seat;
    }
    return null;
}
