import { describe, it, expect } from 'vitest';
import { startBoard, openingRemovals, replyRemovals, movesFrom, legalMoves, findMove, boardAfter, countPieces, coordName, normalizeSize, sideOfSeat, FIRST, SECOND } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

describe('始めの並び', () => {
    it('6×6 は市松で、黒と白が18個ずつ。左上の角は黒', () => {
        const board = startBoard(6);
        expect(board).toHaveLength(36);
        expect(countPieces(board)).toEqual({ 1: 18, 2: 18 });
        expect(board[0]).toBe(FIRST);
        expect(board[1]).toBe(SECOND);
        expect(board[6]).toBe(SECOND);
    });

    it('8×8 は32個ずつ。盤の広さは 6 と 8 だけ（知らない値は 6）', () => {
        expect(countPieces(startBoard(8))).toEqual({ 1: 32, 2: 32 });
        expect([6, 8, '8', 7, undefined, null].map(normalizeSize)).toEqual([6, 8, 8, 6, 6, 6]);
    });

    it('席から陣営：黒の席だけ 1', () => {
        expect([sideOfSeat(0, 0), sideOfSeat(1, 0), sideOfSeat(0, 1), sideOfSeat(1, 1)]).toEqual([1, 2, 2, 1]);
    });
});

describe('最初の2手（取り除き）', () => {
    it('黒が取り除けるのは、真ん中の斜めの2つと、黒の角2つ。どれも黒の石', () => {
        for (const n of [6, 8]) {
            const list = openingRemovals(n);
            expect(list).toHaveLength(4);
            const board = startBoard(n);
            list.forEach(s => expect(board[s]).toBe(FIRST));
        }
        expect(openingRemovals(6).sort((a, b) => a - b)).toEqual([0, sq([2, 2]), sq([3, 3]), 35].sort((a, b) => a - b));
    });

    it('白が取り除けるのは、空いたマスの隣（縦か横）の白の石。角は2つ、真ん中は4つ', () => {
        const board = startBoard(6);
        const corner = [...board];
        corner[0] = 0;
        expect(replyRemovals(corner, 0, 6).sort((a, b) => a - b)).toEqual([1, 6]);
        const center = [...board];
        center[sq([2, 2])] = 0;
        expect(replyRemovals(center, sq([2, 2]), 6)).toHaveLength(4);
        replyRemovals(center, sq([2, 2]), 6).forEach(s => expect(board[s]).toBe(SECOND));
    });
});

describe('石の動き', () => {
    it('隣の相手の石を飛び越えて、向こうの空きマスへ。飛び越えた石は取る', () => {
        const board = boardOf([[2, 0]], [[2, 1]]);
        const moves = movesFrom(board, sq([2, 0]));
        expect(moves).toEqual([{ from: sq([2, 0]), to: sq([2, 2]), capture: 1, over: [sq([2, 1])] }]);
        const { board: after, taken } = boardAfter(board, moves[0]);
        expect(taken).toEqual([sq([2, 1])]);
        expect(after[sq([2, 2])]).toBe(FIRST);
        expect(after[sq([2, 0])]).toBe(0);
        expect(after[sq([2, 1])]).toBe(0);
    });

    it('同じ向きなら続けて飛べる。途中で止まる手も選べる', () => {
        const board = boardOf([[2, 0]], [[2, 1], [2, 3]]);
        const moves = movesFrom(board, sq([2, 0]));
        expect(moves.map(m => [m.to, m.capture])).toEqual([[sq([2, 2]), 1], [sq([2, 4]), 2]]);
        expect(moves[1].over).toEqual([sq([2, 1]), sq([2, 3])]);
    });

    it('向こうが空きでなければ飛べない。飛び越えるのは相手の石だけ（自分の石は飛べない）', () => {
        expect(movesFrom(boardOf([[2, 0]], [[2, 1]]).map((v, i) => (i === sq([2, 2]) ? 1 : v)), sq([2, 0]))).toEqual([]);
        expect(movesFrom(boardOf([[2, 0], [2, 2]], []), sq([2, 0]))).toEqual([]);
        // 盤の外へも飛べない
        expect(movesFrom(boardOf([[2, 4]], [[2, 5]]), sq([2, 4]))).toEqual([]);
    });

    it('縦にも飛べる。斜めには飛べない。取らない動きはない', () => {
        const board = boardOf([[1, 1]], [[2, 1], [2, 2]]);
        expect(movesFrom(board, sq([1, 1])).map(m => m.to)).toEqual([sq([3, 1])]);
        expect(legalMoves(boardOf([[1, 1]], []), FIRST)).toEqual([]);
    });

    it('連続して飛ぶとき、途中で向きは変えられない', () => {
        // (2,0) が右へ (2,2) に飛んだあと、下へ (4,2) に飛ぶ手は、1手では作れない
        const board = boardOf([[2, 0]], [[2, 1], [3, 2]]);
        expect(movesFrom(board, sq([2, 0])).map(m => m.to)).toEqual([sq([2, 2])]);
    });

    it('findMove は from・to が合う手を返す。なければ null', () => {
        const board = boardOf([[2, 0]], [[2, 1], [2, 3]]);
        expect(findMove(board, sq([2, 0]), sq([2, 4]))?.capture).toBe(2);
        expect(findMove(board, sq([2, 0]), sq([2, 3]))).toBeNull();
    });

    it('始めの並びから2手取り除くと、黒に動ける手がある', () => {
        for (const n of [6, 8]) {
            for (const removed of openingRemovals(n)) {
                const board = startBoard(n);
                board[removed] = 0;
                for (const r of replyRemovals(board, removed, n)) {
                    const b2 = [...board];
                    b2[r] = 0;
                    expect(legalMoves(b2, FIRST, n).length).toBeGreaterThan(0);
                }
            }
        }
    });

    it('呼び名は、列 A〜、段は下から 1〜', () => {
        expect(coordName(0, 6)).toBe('A6');
        expect(coordName(35, 6)).toBe('F1');
        expect(coordName(sq([0, 7], 8), 8)).toBe('H8');
    });
});
