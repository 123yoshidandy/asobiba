import { describe, it, expect } from 'vitest';
import { LINES, SQUARES, initialBoard, sharedTraits, winningGroup, winningCells, unusedPieces, pieceName } from '../public/js/rules.js';
import { dangerMask } from '../public/js/engine.js';

const boardOf = (pieces) => {
    const board = initialBoard();
    Object.entries(pieces).forEach(([c, p]) => { board[c] = p; });
    return board;
};

describe('駒の特徴', () => {
    it('16個はすべて名前が違う。共通の特徴を求める', () => {
        expect(new Set(Array.from({ length: 16 }, (_, p) => pieceName(p))).size).toBe(16);
        expect(sharedTraits([0, 1, 2, 3])).toEqual([2, 3]);
        expect(sharedTraits([15, 14, 13, 12])).toEqual([2, 3]);
        expect(sharedTraits([0, 15, 5, 10])).toEqual([]);
    });
});

describe('そろったかの判定', () => {
    it('並びは10本、四角は9個', () => {
        expect(LINES).toHaveLength(10);
        expect(SQUARES).toHaveLength(9);
    });

    it('縦・横・斜めは勝ち。2×2 は選んだときだけ', () => {
        expect(winningGroup(boardOf({ 0: 0, 5: 1, 10: 2, 15: 3 }), 15)?.cells).toEqual([0, 5, 10, 15]);
        expect(winningGroup(boardOf({ 0: 0, 1: 1, 2: 2 }), 2)).toBeNull();
        const square = boardOf({ 0: 0, 1: 1, 4: 2, 5: 3 });
        expect(winningGroup(square, 5, false)).toBeNull();
        expect(winningGroup(square, 5, true)?.cells).toEqual([0, 1, 4, 5]);
    });

    it('置くとそろう駒の集合は、実際に置いて調べた結果と同じ', () => {
        const board = boardOf({ 0: 0, 1: 1, 2: 2, 5: 9, 10: 12, 4: 7 });
        for (const square of [false, true]) {
            const danger = dangerMask(board, square ? [...LINES, ...SQUARES] : LINES);
            unusedPieces(board).forEach(p => {
                expect(Boolean((danger >> p) & 1), `${p}`).toBe(winningCells(board, p, square).length > 0);
            });
        }
    });
});
