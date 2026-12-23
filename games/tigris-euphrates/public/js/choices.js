/**
 * 画面の「どれを選んだか」を決める小さな関数（DOM に依存しない）
 */

import { squareCells, rowOf, colOf } from './board.js';

// 盤を押して、記念碑を建てる正方形を選ぶ。押したマスを含むものが2つ以上あれば、押すたびに順に替わる
export function pickSquare(squares, current, cell) {
    const hits = squares.filter(top => squareCells(top).includes(cell));
    if (!hits.length) return current;
    return hits[(hits.indexOf(current) + 1) % hits.length];
}

// 選んでいる正方形（候補になければ、1つ目）
export const chosenSquare = (squares, current) => (squares.includes(current) ? current : squares[0]);

// 盤を押したときの下書きと確定。point は押した位置（マス単位の小数）
// 置けないマスは、近い置けるマスに吸い付けて下書きにする。確定するのは、下書きのマスそのものを押したときだけ
export function tapCell({ legal, cell, point, target, snap }) {
    if (legal.has(cell)) return { pick: cell, confirm: cell === target };
    let pick = null;
    let best = Infinity;
    legal.forEach(c => {
        const d = Math.hypot((colOf(c) + 0.5) - point.x, (rowOf(c) + 0.5) - point.y);
        if (d < best) {
            best = d;
            pick = c;
        }
    });
    return { pick: best > snap ? null : pick, confirm: false };
}
