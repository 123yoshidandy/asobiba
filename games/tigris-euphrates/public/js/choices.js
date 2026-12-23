/**
 * 画面の「どれを選んだか」を決める小さな関数（DOM に依存しない）
 */

import { squareCells } from './board.js';

// 盤を押して、記念碑を建てる正方形を選ぶ。押したマスを含むものが2つ以上あれば、押すたびに順に替わる
export function pickSquare(squares, current, cell) {
    const hits = squares.filter(top => squareCells(top).includes(cell));
    if (!hits.length) return current;
    return hits[(hits.indexOf(current) + 1) % hits.length];
}

// 選んでいる正方形（候補になければ、1つ目）
export const chosenSquare = (squares, current) => (squares.includes(current) ? current : squares[0]);
