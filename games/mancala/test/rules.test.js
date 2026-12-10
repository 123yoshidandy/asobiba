import { describe, it, expect } from 'vitest';
import { initialBoard, applyMove, legalMoves, oppositeOf, storeOf, pitsOf, sideSeeds, TOTAL } from '../public/js/rules.js';

const total = (board) => board.reduce((s, n) => s + n, 0);

describe('初期配置', () => {
    it('各穴に4個ずつ、ストアは空。合計48個', () => {
        const board = initialBoard();
        expect(board).toEqual([4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0]);
        expect(total(board)).toBe(TOTAL);
        expect(legalMoves(board, 0)).toEqual([0, 1, 2, 3, 4, 5]);
        expect(legalMoves(board, 1)).toEqual([7, 8, 9, 10, 11, 12]);
    });

    it('向かいの穴・ストア・側の穴の番号', () => {
        expect(oppositeOf(0)).toBe(12);
        expect(oppositeOf(5)).toBe(7);
        expect([storeOf(0), storeOf(1)]).toEqual([6, 13]);
        expect(pitsOf(1)).toEqual([7, 8, 9, 10, 11, 12]);
    });
});

describe('種まき', () => {
    it('反時計回りに1つずつ蒔く。元の穴は空になる', () => {
        const r = applyMove(initialBoard(), 0, 1);
        expect(r.path).toEqual([2, 3, 4, 5]);
        expect(r.board.slice(0, 7)).toEqual([4, 0, 5, 5, 5, 5, 0]);
        expect(r.extra).toBe(false);
        expect(r.captured).toBe(null);
    });

    it('最後が自分のストアなら、もう一度（続けて打てる）', () => {
        const r = applyMove(initialBoard(), 0, 2); // 4個：3,4,5,ストア
        expect(r.path).toEqual([3, 4, 5, 6]);
        expect(r.board[6]).toBe(1);
        expect(r.extra).toBe(true);
    });

    it('自分のストアには入れ、相手のストアは飛ばす', () => {
        const board = initialBoard();
        board[5] = 4; // 6, 7, 8, 9
        const r = applyMove(board, 0, 5);
        expect(r.path).toEqual([6, 7, 8, 9]);
        const big = initialBoard();
        big[5] = 9; // 6,7,8,9,10,11,12, (13 を飛ばす) 0, 1
        const r2 = applyMove(big, 0, 5);
        expect(r2.path).toEqual([6, 7, 8, 9, 10, 11, 12, 0, 1]);
        expect(r2.board[13]).toBe(0);
        const mirror = initialBoard();
        mirror[12] = 4; // 13, 0, 1, 2（相手のストア 6 は飛ばす）
        mirror[0] = 4;
        const r3 = applyMove(mirror, 1, 12);
        expect(r3.path).toEqual([13, 0, 1, 2]);
        const mirror2 = initialBoard();
        mirror2[12] = 9;
        const r4 = applyMove(mirror2, 1, 12);
        expect(r4.path).toEqual([13, 0, 1, 2, 3, 4, 5, 7, 8]);
        expect(r4.board[6]).toBe(0);
    });

    it('13個以上なら1周して、元の穴にも入れる（元の穴は空とみなして取る）', () => {
        const board = [13, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0];
        const r = applyMove(board, 0, 0);
        // 13個：1〜6, 7〜12（13 を飛ばす）で12個、13個目が元の穴 0
        expect(r.path.length).toBe(13);
        expect(r.path.at(-1)).toBe(0);
        // 元の穴に1個だけ入り（空だった）、向かい（穴 12）に種があるので取る
        expect(r.captured).toEqual({ pit: 0, from: 12, count: 2 });
        expect(r.board[6]).toBe(1 + 2);
    });
});

describe('取る', () => {
    it('最後が自分の空の穴で、向かいに種があれば、向かいと最後の1つを取る', () => {
        const board = [1, 0, 0, 0, 0, 5, 0, 0, 2, 0, 0, 3, 0, 0];
        const r = applyMove(board, 0, 0); // 穴 1（空）で終わり、向かいは穴 11
        expect(r.captured).toEqual({ pit: 1, from: 11, count: 4 });
        expect(r.board[6]).toBe(4);
    });

    it('取る例：向かいの3個と最後の1個がストアに入る', () => {
        const board = [2, 0, 0, 0, 0, 5, 0, 0, 0, 3, 0, 0, 0, 0];
        const r = applyMove(board, 0, 0); // 1, 2 へ。最後は穴 2（空）、向かいは穴 10（空）なので取らない
        expect(r.captured).toBe(null);
        const b2 = [2, 0, 0, 0, 0, 5, 0, 0, 0, 0, 3, 0, 0, 1];
        b2[7] = 2; // 向かいを取っても、相手の側に種が残って終わらない
        const r2 = applyMove(b2, 0, 0);
        expect(r2.captured).toEqual({ pit: 2, from: 10, count: 4 });
        expect(r2.over).toBe(false);
        expect(r2.board[6]).toBe(4);
        expect(r2.board[10]).toBe(0);
        expect(r2.board[2]).toBe(0);
        expect(total(r2.board)).toBe(total(b2));
    });

    it('向かいが空なら取らない（種は穴に残る）', () => {
        const board = [1, 0, 0, 0, 0, 5, 0, 4, 0, 0, 0, 0, 0, 0];
        const r = applyMove(board, 0, 0);
        expect(r.captured).toBe(null);
        expect(r.board[1]).toBe(1);
    });

    it('相手の側の空の穴では取らない', () => {
        const board = [0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0];
        board[8] = 0;
        board[9] = 5;
        const r = applyMove(board, 0, 5); // 6, 7, 8 へ。最後は相手の空の穴 8
        expect(r.captured).toBe(null);
    });

    it('すでに種のある穴で終わっても取らない', () => {
        const r = applyMove(initialBoard(), 0, 0); // 4個：1〜4。穴 4 は5個になる
        expect(r.captured).toBe(null);
    });
});

describe('終わりと残りの種', () => {
    it('側の穴が空になったら終わり。相手の側に残る種は、その持ち主のストアへ', () => {
        const board = [0, 0, 0, 0, 1, 0, 10, 3, 2, 0, 0, 0, 0, 5];
        const r = applyMove(board, 0, 4); // 5 へ入れて、穴 5 に1個（空だった）。向かい 7 に3個を取る
        expect(r.captured).toEqual({ pit: 5, from: 7, count: 4 });
        expect(r.over).toBe(true);
        expect(r.swept).toEqual({ seat: 1, count: 2 });
        expect(r.board[6]).toBe(14);
        expect(r.board[13]).toBe(7);
        expect(total(r.board)).toBe(total(board));
        expect(pitsOf(0).concat(pitsOf(1)).every(i => r.board[i] === 0)).toBe(true);
    });

    it('相手の側が空になったときは、自分の側に残る種が自分のストアへ', () => {
        const board = [0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 20];
        const r = applyMove(board, 0, 2); // 3, 4, 5 へ。相手の穴 12 には1個残っているので終わらない
        expect(r.over).toBe(false);
        const board2 = [0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20];
        const r2 = applyMove(board2, 0, 2);
        expect(r2.over).toBe(true);
        expect(r2.swept).toEqual({ seat: 0, count: 3 });
        expect(r2.board[6]).toBe(3);
    });

    it('最後がストアでも、側が空になれば「もう一度」ではなく終わり', () => {
        const board = [0, 0, 0, 0, 0, 1, 5, 4, 0, 0, 0, 0, 0, 0];
        const r = applyMove(board, 0, 5);
        expect(r.over).toBe(true);
        expect(r.extra).toBe(false);
        expect(sideSeeds(r.board, 1)).toBe(0);
        expect(r.board[13]).toBe(4);
        expect(r.board[6]).toBe(6);
    });

    it('種の合計は、どの手でも変わらない', () => {
        let board = initialBoard();
        let seat = 0;
        for (let i = 0; i < 60; i++) {
            const moves = legalMoves(board, seat);
            if (!moves.length) break;
            const r = applyMove(board, seat, moves[i % moves.length]);
            board = r.board;
            expect(total(board)).toBe(TOTAL);
            if (r.over) break;
            if (!r.extra) seat = 1 - seat;
        }
    });
});
