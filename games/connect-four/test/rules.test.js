import { describe, it, expect } from 'vitest';
import { RED, YELLOW, dropRow, legalColumns, applyDrop, winLineAt, isFull, countDiscs, emptyBoard, cellOf } from '../public/js/rules.js';
import { boardOf } from './helpers.js';

describe('コマの落ち方', () => {
    it('空の盤では一番下の段（5）に止まり、積むと1段ずつ上がる', () => {
        let board = emptyBoard();
        expect(dropRow(board, 3)).toBe(5);
        for (let i = 0; i < 6; i++) {
            const result = applyDrop(board, 3, i % 2 ? YELLOW : RED);
            expect(result.row).toBe(5 - i);
            board = result.board;
        }
        expect(dropRow(board, 3)).toBe(-1);
        expect(applyDrop(board, 3, RED)).toBeNull();
        expect(legalColumns(board)).toEqual([0, 1, 2, 4, 5, 6]);
    });

    it('もとの盤は変えない', () => {
        const board = emptyBoard();
        applyDrop(board, 0, RED);
        expect(board.every(s => s === 0)).toBe(true);
    });
});

describe('4つ並びの判定', () => {
    it('横・縦・右下がり・右上がりを見つける', () => {
        const h = boardOf(['.......', '.......', '.......', '.......', '.......', '.RRRR..']);
        expect(winLineAt(h, cellOf(5, 2))).toEqual([36, 37, 38, 39]);
        const v = boardOf(['.......', '.......', 'Y......', 'Y......', 'Y......', 'Y......']);
        expect(winLineAt(v, cellOf(2, 0))).toHaveLength(4);
        const down = boardOf(['R......', '.R.....', '..R....', '...R...', '.......', '.......']);
        expect(winLineAt(down, cellOf(1, 1))).toEqual([0, 8, 16, 24]);
        const up = boardOf(['.......', '.......', '...R...', '..R....', '.R.....', 'R......']);
        expect(winLineAt(up, cellOf(3, 2))).toEqual([cellOf(2, 3), cellOf(3, 2), cellOf(4, 1), cellOf(5, 0)].sort((a, b) => a - b));
    });

    it('3つでは並びにならず、色が混ざる線も数えない', () => {
        const board = boardOf(['.......', '.......', '.......', '.......', '.......', 'RRRY...']);
        expect(winLineAt(board, cellOf(5, 0))).toBeNull();
        expect(winLineAt(board, cellOf(0, 0))).toBeNull();
    });

    it('盤の端で回り込まない（右端と次の段の左端は続かない）', () => {
        const wrap = boardOf(['.......', '.......', '.......', '.......', 'RR.....', '....RRR']);
        expect(winLineAt(wrap, cellOf(5, 6))).toBeNull();
        expect(winLineAt(wrap, cellOf(4, 0))).toBeNull();
    });

    it('5つ以上並んでも、全部を返す', () => {
        const board = boardOf(['.......', '.......', '.......', '.......', '.......', 'RRRRR..']);
        expect(winLineAt(board, cellOf(5, 2))).toHaveLength(5);
    });
});

describe('盤の数え方', () => {
    it('埋まったかどうかとコマの数', () => {
        expect(isFull(emptyBoard())).toBe(false);
        expect(isFull(Array(42).fill(RED))).toBe(true);
        expect(countDiscs(boardOf(['.......', '.......', '.......', '.......', '.R.....', 'RY.....']))).toEqual({ red: 2, yellow: 1, empty: 39 });
    });
});
