import { describe, it, expect } from 'vitest';
import { X, O, DRAW_BOARD, CELLS, LINES, boardOf, posOf, squareOf, boardName, coordName, lineWinner, ownerOfBoard, computeOwners, bigWinner, forcedBoard, legalMoves, hasOpenBoard, countMarks, countBoards, markToMove, markOf, emptyCells, emptyOwners } from '../public/js/rules.js';
import { cellsOf } from './helpers.js';

describe('マスの番号', () => {
    it('小盤 * 9 + 位置。小盤と位置に分けて、また合わせられる', () => {
        expect(CELLS).toBe(81);
        for (let sq = 0; sq < CELLS; sq++) expect(squareOf(boardOf(sq), posOf(sq))).toBe(sq);
        expect([boardOf(80), posOf(80)]).toEqual([8, 8]);
        expect([boardOf(13), posOf(13)]).toEqual([1, 4]);
    });

    it('呼び名は、左上・上・右上…の位置で言う', () => {
        expect(boardName(2)).toBe('右上の小盤');
        expect(coordName(4 * 9 + 2)).toBe('中央の小盤の右上');
    });

    it('印は先手の席が朱', () => {
        expect([markOf(0, 0), markOf(1, 0), markOf(0, 1), markOf(1, 1)]).toEqual([X, O, O, X]);
    });
});

describe('三目の判定', () => {
    it('8本の並びのどれでも、同じ印の3つで三目になる', () => {
        LINES.forEach(line => {
            const marks = Array(9).fill(0);
            line.forEach(c => { marks[c] = O; });
            expect(lineWinner(marks)).toEqual({ mark: O, line });
        });
        expect(lineWinner(Array(9).fill(0))).toBe(null);
        expect(lineWinner([X, O, X, 0, 0, 0, 0, 0, 0])).toBe(null);
    });

    it('小盤の持ち主：三目なら取った人、三目なしで埋まれば引き分け、それ以外は未定', () => {
        const cells = cellsOf({ 0: 'XXX......', 1: 'OO.OXX...', 2: 'XOXXOOOXX', 3: 'XXXOOXOXO' });
        expect(ownerOfBoard(cells, 0)).toBe(X);
        expect(ownerOfBoard(cells, 1)).toBe(0);
        expect(ownerOfBoard(cells, 2)).toBe(DRAW_BOARD);
        // 満杯でも、三目があれば引き分けではなく取った人のもの
        expect(ownerOfBoard(cells, 3)).toBe(X);
        expect(computeOwners(cells).slice(0, 4)).toEqual([X, 0, DRAW_BOARD, X]);
    });

    it('大盤の三目は、取った小盤だけで数える。引き分けの小盤は、どちらの並びにも入らない', () => {
        expect(bigWinner([X, 0, 0, 0, X, 0, 0, 0, X])).toEqual({ mark: X, line: [0, 4, 8] });
        expect(bigWinner([O, O, O, 0, 0, 0, 0, 0, 0])?.mark).toBe(O);
        expect(bigWinner([X, DRAW_BOARD, X, 0, 0, 0, 0, 0, 0])).toBe(null);
        expect(bigWinner(emptyOwners())).toBe(null);
        expect(hasOpenBoard([X, O, X, O, X, O, DRAW_BOARD, X, 0])).toBe(true);
        expect(hasOpenBoard([X, O, X, O, X, O, DRAW_BOARD, X, O])).toBe(false);
    });
});

describe('送り先と、打てるマス', () => {
    it('打ったマスの位置の小盤に送られる。その小盤が決まっていれば、どこでもよい（-1）。最初の手も -1', () => {
        const owners = [0, 0, X, 0, 0, 0, 0, 0, DRAW_BOARD];
        expect(forcedBoard(owners, 1)).toBe(1);
        expect(forcedBoard(owners, 9 * 3 + 2)).toBe(-1);   // 位置2の小盤は朱が取っている
        expect(forcedBoard(owners, 8)).toBe(-1);           // 位置8の小盤は引き分け
        expect(forcedBoard(owners, null)).toBe(-1);
    });

    it('送り先があれば、その小盤の空きマスだけ。なければ、決まっていない小盤の空きマスの全部', () => {
        const cells = cellsOf({ 0: 'XXX......', 4: 'XO.......' });
        const owners = computeOwners(cells);
        expect(legalMoves(cells, owners, 4)).toEqual([38, 39, 40, 41, 42, 43, 44].filter(sq => cells[sq] === 0));
        const free = legalMoves(cells, owners, -1);
        expect(free.some(sq => boardOf(sq) === 0)).toBe(false);   // 取られた小盤には打てない
        expect(free.length).toBe(81 - 3 - 2 - 6);                  // 全マスから、取られた小盤の9マスと、4番の2つを除く
        expect(legalMoves(cells, owners, 0)).toEqual([]);          // 取られた小盤が送り先になることはないが、あっても打てない
    });

    it('数える関数', () => {
        const cells = cellsOf({ 0: 'XXXOO....', 1: 'O........' });
        expect(countMarks(cells)).toEqual({ x: 3, o: 3, empty: 75 });
        expect(countBoards([X, O, O, DRAW_BOARD, 0, 0, 0, 0, 0])).toEqual({ x: 1, o: 2, draw: 1, open: 5 });
        expect(markToMove(cells)).toBe(X);
        expect(markToMove(emptyCells())).toBe(X);
    });
});
