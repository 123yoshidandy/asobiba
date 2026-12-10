import { describe, it, expect } from 'vitest';
import { ORANGE, VIOLET, SIZES, startBoard, movesFrom, legalMoves, winnerOf, countPieces, normalizeSize, colorOf, coordName, goalRow } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

describe('盤の大きさ', () => {
    it('6 と 8 だけ。知らない値は 8', () => {
        expect(SIZES).toEqual([6, 8]);
        expect([6, '6', 8, '8'].map(normalizeSize)).toEqual([6, 6, 8, 8]);
        expect([7, null, undefined, 'x'].map(normalizeSize)).toEqual([8, 8, 8, 8]);
    });

    it('始めの並びは、手前の2列に n 個ずつ（8×8 は16個、6×6 は12個）', () => {
        for (const n of SIZES) {
            const board = startBoard(n);
            expect(board).toHaveLength(n * n);
            expect(countPieces(board)).toEqual({ orange: 2 * n, violet: 2 * n });
            // 橙は下の2列、紫は上の2列
            for (let c = 0; c < n; c++) {
                expect([board[sq([n - 1, c], n)], board[sq([n - 2, c], n)]]).toEqual([ORANGE, ORANGE]);
                expect([board[sq([0, c], n)], board[sq([1, c], n)]]).toEqual([VIOLET, VIOLET]);
            }
        }
    });

    it('始めの局面の手：橙は前の2列目の駒だけが、前と斜め前の3方向（端は2方向）に動ける', () => {
        for (const n of SIZES) {
            const moves = legalMoves(startBoard(n), n, ORANGE);
            // 2列目の n 個の駒：中の駒は3手、両端は2手
            expect(moves).toHaveLength(3 * (n - 2) + 2 * 2);
            expect(moves.every(m => !m.capture)).toBe(true);
        }
    });
});

describe('駒の動き', () => {
    it('前と斜め前に1マス。前は空きだけ、斜め前は空きか相手の駒（取る）', () => {
        const board = boardOf(8, [[4, 3]], [[3, 4]]);
        const moves = movesFrom(board, 8, ORANGE, sq([4, 3]));
        expect(moves.map(m => [m.to, m.capture]).sort()).toEqual([[sq([3, 2]), false], [sq([3, 3]), false], [sq([3, 4]), true]].sort());
    });

    it('真正面に相手がいると、前へは動けず取れない（斜めは取れる）', () => {
        const board = boardOf(8, [[4, 3]], [[3, 3], [3, 4]]);
        const moves = movesFrom(board, 8, ORANGE, sq([4, 3]));
        expect(moves.map(m => m.to).sort()).toEqual([sq([3, 2]), sq([3, 4])].sort());
        expect(moves.find(m => m.to === sq([3, 4])).capture).toBe(true);
    });

    it('味方がいるマスへは動けない。後ろや横には動けない', () => {
        const board = boardOf(8, [[4, 3], [3, 3], [3, 2], [4, 4]], []);
        const moves = movesFrom(board, 8, ORANGE, sq([4, 3]));
        expect(moves.map(m => m.to)).toEqual([sq([3, 4])]);
    });

    it('紫は下へ進む。盤の端の列では、盤の外へは出ない', () => {
        const board = boardOf(8, [], [[2, 0]]);
        const moves = movesFrom(board, 8, VIOLET, sq([2, 0]));
        expect(moves.map(m => m.to).sort()).toEqual([sq([3, 0]), sq([3, 1])].sort());
    });

    it('自分の駒でないマスや空きマスの手は空', () => {
        const board = boardOf(8, [[4, 3]], []);
        expect(movesFrom(board, 8, VIOLET, sq([4, 3]))).toEqual([]);
        expect(movesFrom(board, 8, ORANGE, sq([5, 3]))).toEqual([]);
    });
});

describe('勝ち負け', () => {
    it('橙は上の端（r=0）、紫は下の端（r=n-1）に届くと勝ち', () => {
        expect(goalRow(ORANGE, 8)).toBe(0);
        expect(goalRow(VIOLET, 6)).toBe(5);
        expect(winnerOf(boardOf(8, [[0, 2]], [[3, 3]]), 8)).toEqual({ color: ORANGE, reason: 'goal', sq: sq([0, 2]) });
        expect(winnerOf(boardOf(6, [[3, 3]], [[5, 1]]), 6)).toEqual({ color: VIOLET, reason: 'goal', sq: sq([5, 1], 6) });
    });

    it('相手の駒がなくなっても勝ち。まだなら null', () => {
        expect(winnerOf(boardOf(8, [[4, 4]], []), 8)).toEqual({ color: ORANGE, reason: 'wiped', sq: -1 });
        expect(winnerOf(boardOf(8, [], [[4, 4]]), 8)).toEqual({ color: VIOLET, reason: 'wiped', sq: -1 });
        expect(winnerOf(startBoard(8), 8)).toBeNull();
    });
});

describe('補助', () => {
    it('席から色：橙の席だけ橙', () => {
        expect([colorOf(0, 0), colorOf(1, 0), colorOf(0, 1), colorOf(1, 1)]).toEqual([ORANGE, VIOLET, VIOLET, ORANGE]);
    });

    it('マスの呼び名は、橙の側の端を1とする', () => {
        expect(coordName(sq([7, 0]), 8)).toBe('A1');
        expect(coordName(sq([0, 7]), 8)).toBe('H8');
        expect(coordName(sq([5, 2], 6), 6)).toBe('C1');
    });
});
