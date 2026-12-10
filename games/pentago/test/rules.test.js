import { describe, it, expect } from 'vitest';
import { LINES, QUAD_CELLS, rotated, inverseDir, movedTo, fiveMask, fiveLines, quadOf, coordName, countStones, colorToMove, emptyBoard, BLACK, WHITE } from '../public/js/rules.js';
import { boardOf } from './helpers.js';

describe('小盤と回転', () => {
    it('小盤は4枚で、それぞれ3×3の9マス。全部で36マスを重なりなく覆う', () => {
        expect(QUAD_CELLS.map(c => c.length)).toEqual([9, 9, 9, 9]);
        expect([...new Set(QUAD_CELLS.flat())].length).toBe(36);
        expect(QUAD_CELLS[1][0]).toBe(3);
        expect(QUAD_CELLS[2][0]).toBe(18);
        expect(quadOf(35)).toBe(3);
        expect(quadOf(5)).toBe(1);
    });

    it('時計回り：左上の角の石は右上の角へ、上の辺の真ん中は右の辺の真ん中へ', () => {
        const board = boardOf([0, 1]);
        const next = rotated(board, 0, 'cw');
        expect(next[2]).toBe(BLACK);      // (0,0) → (0,2)
        expect(next[8]).toBe(BLACK);      // (0,1) → (1,2)
        expect(next[0]).toBe(0);
        expect(next[1]).toBe(0);
    });

    it('反時計回り：左上の角の石は左下の角へ', () => {
        const next = rotated(boardOf([0]), 0, 'ccw');
        expect(next[12]).toBe(BLACK);     // (0,0) → (2,0)
    });

    it('4回回すと元に戻り、逆向きに回すと戻る。ほかの小盤は動かない。真ん中の石は動かない', () => {
        const board = boardOf([0, 4, 9, 20, 33], [7, 14, 25, 31]);
        for (const quad of [0, 1, 2, 3]) {
            let b = board;
            for (let i = 0; i < 4; i++) b = rotated(b, quad, 'cw');
            expect(b).toEqual(board);
            expect(rotated(rotated(board, quad, 'ccw'), quad, inverseDir('ccw'))).toEqual(board);
            const once = rotated(board, quad, 'cw');
            QUAD_CELLS.forEach((cells, q) => {
                if (q !== quad) cells.forEach(s => expect(once[s]).toBe(board[s]));
            });
            expect(once[QUAD_CELLS[quad][4]]).toBe(board[QUAD_CELLS[quad][4]]);
        }
    });

    it('引数の盤は変えず、石の数も変わらない', () => {
        const board = boardOf([0, 1, 2], [3]);
        const copy = [...board];
        const next = rotated(board, 0, 'cw');
        expect(board).toEqual(copy);
        expect(countStones(next)).toEqual(countStones(board));
    });

    it('movedTo は、回したあとに石が移るマスと一致する', () => {
        for (const quad of [0, 1, 2, 3]) {
            for (const dir of ['cw', 'ccw']) {
                for (let s = 0; s < 36; s++) {
                    const board = boardOf([s]);
                    expect(rotated(board, quad, dir)[movedTo(s, quad, dir)]).toBe(BLACK);
                }
            }
        }
    });
});

describe('5つ並び', () => {
    it('窓は32本（横12・縦12・斜め8）', () => {
        expect(LINES.length).toBe(32);
    });

    it('横・縦・斜め（右下がり・左下がり）の5つ並びを見つける。4つでは足りない', () => {
        expect(fiveMask(boardOf([6, 7, 8, 9, 10]))).toBe(1);
        expect(fiveMask(boardOf([], [1, 7, 13, 19, 25]))).toBe(2);
        expect(fiveMask(boardOf([0, 7, 14, 21, 28]))).toBe(1);
        expect(fiveMask(boardOf([5, 10, 15, 20, 25]))).toBe(1);
        expect(fiveMask(boardOf([0, 1, 2, 3]))).toBe(0);
        expect(fiveMask(emptyBoard())).toBe(0);
    });

    it('6つ並んでも5つ並びとして数え、両方の色にあれば 3', () => {
        expect(fiveMask(boardOf([0, 1, 2, 3, 4, 5]))).toBe(1);
        expect(fiveMask(boardOf([0, 1, 2, 3, 4], [30, 31, 32, 33, 34]))).toBe(3);
    });

    it('行をまたいだ並びは5つ並びではない（端の折り返し）', () => {
        expect(fiveMask(boardOf([4, 5, 6, 7, 8]))).toBe(0);
    });

    it('fiveLines は、重なる窓を1つにまとめる', () => {
        const lines = fiveLines(boardOf([0, 1, 2, 3, 4, 5]));
        expect(lines).toHaveLength(1);
        expect(lines[0].cells).toEqual([0, 1, 2, 3, 4, 5]);
    });
});

describe('そのほか', () => {
    it('呼び名と手番', () => {
        expect(coordName(0)).toBe('A1');
        expect(coordName(35)).toBe('F6');
        expect(colorToMove(emptyBoard())).toBe(BLACK);
        expect(colorToMove(boardOf([0], []))).toBe(WHITE);
    });
});
