import { describe, it, expect } from 'vitest';
import { CELLS, COLS, ROWS, CENTER, COORDS, NEIGHBORS, LINES, PIECES, ptName, ptOf, capturedBy, placeOptions, moveList, removeOptions, positionHash, countOn } from '../public/js/rules.js';
import { boardOf } from './helpers.js';

describe('盤の形', () => {
    it('5列×5行の25マス。名前は a〜e・1〜5 で重ならず、名前からマスに戻せる。駒は各自12個。中央は c3', () => {
        expect([COLS, ROWS, CELLS, PIECES]).toEqual([5, 5, 25, 12]);
        const names = Array.from({ length: CELLS }, (_, pt) => ptName(pt));
        expect(new Set(names).size).toBe(25);
        names.forEach((name, pt) => expect(ptOf(name)).toBe(pt));
        expect(ptName(0)).toBe('a5');
        expect(ptName(4)).toBe('e5');
        expect(ptName(24)).toBe('e1');
        expect(ptOf('f1')).toBe(-1);
        expect(COORDS[ptOf('c3')]).toEqual([2, 2]);
        expect(CENTER).toBe(ptOf('c3'));
    });

    it('隣は縦と横の4方向（角2・辺3・中4）で、行き来できる。ななめは隣ではない', () => {
        const degrees = NEIGHBORS.map(list => list.length);
        expect(degrees.filter(n => n === 2)).toHaveLength(4);
        expect(degrees.filter(n => n === 3)).toHaveLength(12);
        expect(degrees.filter(n => n === 4)).toHaveLength(9);
        NEIGHBORS.forEach((list, pt) => list.forEach(q => expect(NEIGHBORS[q]).toContain(pt)));
        expect(NEIGHBORS[ptOf('b4')]).toContain(ptOf('b3'));
        expect(NEIGHBORS[ptOf('b4')]).not.toContain(ptOf('c3'));
    });

    it('はさみの組：各マスから、縦横の1つ隣と2つ隣。盤の外にはみ出すものはない', () => {
        expect(LINES[ptOf('a5')]).toHaveLength(2);
        expect(LINES[CENTER]).toHaveLength(4);
        expect(LINES[ptOf('a3')].map(l => [l.near, l.far])).toContainEqual([ptOf('b3'), ptOf('c3')]);
        LINES.forEach(list => list.forEach(({ near, far }) => {
            expect(near).toBeGreaterThanOrEqual(0);
            expect(far).toBeLessThan(CELLS);
        }));
    });
});

describe('取り', () => {
    it('動かした駒と、同じ向きの先にある自分の駒で、間の相手の駒をはさむと取れる', () => {
        const board = boardOf({ a3: 1, b3: 2, c3: 1 });
        expect(capturedBy(board, 1, ptOf('c3'))).toEqual([ptOf('b3')]);
        expect(capturedBy(boardOf({ c5: 1, c4: 2, c3: 1 }), 1, ptOf('c3'))).toEqual([ptOf('c4')]);
    });

    it('同時に何方向でも取れる。ななめや、間が空き・自分の駒・2個のときは取れない', () => {
        const four = boardOf({ c3: 1, c4: 2, c5: 1, d3: 2, e3: 1, c2: 2, c1: 1, b3: 2, a3: 1 });
        expect(capturedBy(four, 1, CENTER).sort((x, y) => x - y)).toEqual([ptOf('c4'), ptOf('b3'), ptOf('d3'), ptOf('c2')].sort((x, y) => x - y));
        expect(capturedBy(boardOf({ a5: 1, b4: 2, c3: 1 }), 1, ptOf('c3'))).toEqual([]);         // ななめ
        expect(capturedBy(boardOf({ a3: 1, c3: 1 }), 1, ptOf('c3'))).toEqual([]);                // 間が空き
        expect(capturedBy(boardOf({ a3: 1, b3: 1, c3: 1 }), 1, ptOf('c3'))).toEqual([]);         // 間が自分の駒
        expect(capturedBy(boardOf({ a3: 1, b3: 2, c3: 2, d3: 1 }), 1, ptOf('d3'))).toEqual([]);  // 間が2個
        expect(capturedBy(boardOf({ a3: 2, b3: 2, c3: 1 }), 1, ptOf('c3'))).toEqual([]);         // 向こうが相手の駒
    });

    it('相手の2つの駒の間に自分から動いて入っても、その駒は取られない（取りは動かした駒だけが起こす）', () => {
        const board = boardOf({ b3: 2, c3: 1, d3: 2 });
        expect(capturedBy(board, 1, ptOf('c3'))).toEqual([]);
    });
});

describe('置ける所と動ける手', () => {
    it('置けるのは、中央をのぞく空きマス', () => {
        const board = boardOf({ a5: 1, e1: 2 });
        const list = placeOptions(board).map(m => m.pt);
        expect(list).toHaveLength(22);
        expect(list).not.toContain(ptOf('a5'));
        expect(list).not.toContain(CENTER);
    });

    it('動けるのは、縦か横の隣の空きマスへ1マス。自分の駒だけ。ななめは動けない', () => {
        const board = boardOf({ a5: 1, b5: 2, a4: 2 });
        expect(moveList(board, 1)).toEqual([]); // 隣の2マスが埋まっている
        const open = boardOf({ c3: 1, d3: 2 });
        const moves = moveList(open, 1);
        expect(moves).toHaveLength(3);
        expect(moves.every(m => m.from === ptOf('c3') && m.to !== ptOf('d3'))).toBe(true);
        expect(moves.map(m => m.to)).not.toContain(ptOf('d4'));
        expect(countOn(open, 1)).toBe(1);
    });

    it('取れる手だけを選べる。駒を指定すると、その駒だけ', () => {
        const board = boardOf({ a3: 1, b3: 2, c2: 1, e5: 1, e4: 2 });
        expect(moveList(board, 1, { capturing: true })).toEqual([{ from: ptOf('c2'), to: ptOf('c3') }]);
        expect(moveList(board, 1, { only: ptOf('e5') }).every(m => m.from === ptOf('e5'))).toBe(true);
        expect(moveList(board, 1, { only: ptOf('e5'), capturing: true })).toEqual([]);
        // 調べたあとも、盤はもとのまま
        expect(board).toEqual(boardOf({ a3: 1, b3: 2, c2: 1, e5: 1, e4: 2 }));
    });
});

describe('動けないときの取り除きと局面の印', () => {
    it('取り除けるのは、自分の駒の隣にある相手の駒だけ', () => {
        const board = boardOf({ a5: 1, b5: 2, a4: 2, c5: 2, e1: 2 });
        expect(removeOptions(board, 1).map(m => m.pt).sort((x, y) => x - y)).toEqual([ptOf('b5'), ptOf('a4')].sort((x, y) => x - y));
        expect(removeOptions(board, 2).map(m => m.pt)).toEqual([ptOf('a5')]);
    });

    it('局面の印は、盤・手番・続けて動かす駒が違えば変わり、同じなら同じ', () => {
        const board = boardOf({ a5: 1, e1: 2 });
        expect(positionHash(board, 0)).toBe(positionHash([...board], 0));
        expect(positionHash(board, 0)).not.toBe(positionHash(board, 1));
        expect(positionHash(board, 0)).not.toBe(positionHash(board, 0, 3));
        expect(positionHash(board, 0)).not.toBe(positionHash(boardOf({ a5: 1, e2: 2 }), 0));
    });
});
