import { describe, it, expect } from 'vitest';
import { POINTS, COORDS, NEIGHBORS, MILLS, MILLS_AT, ptName, ptOf, inMill, closesMill, formedMills, removableFor, moveList, isFlying, countOn } from '../public/js/rules.js';
import { boardOf } from './helpers.js';

describe('盤の形', () => {
    it('点は24、点の名前は a〜g・1〜7 で重ならず、名前から点に戻せる', () => {
        expect(POINTS).toBe(24);
        const names = Array.from({ length: 24 }, (_, pt) => ptName(pt));
        expect(new Set(names).size).toBe(24);
        names.forEach((name, pt) => expect(ptOf(name)).toBe(pt));
        expect(ptName(0)).toBe('a7');
        expect(ptName(4)).toBe('g1');
        // 真ん中（d4）には点がない
        expect(ptOf('d4')).toBe(-1);
        expect(COORDS.some(([x, y]) => x === 3 && y === 3)).toBe(false);
    });

    it('隣の点は線の数（角2・辺の真ん中は外と内が3、中が4）で、行き来できる', () => {
        const degrees = NEIGHBORS.map(list => list.length);
        expect(degrees.filter(n => n === 2)).toHaveLength(12);
        expect(degrees.filter(n => n === 3)).toHaveLength(8);
        expect(degrees.filter(n => n === 4)).toHaveLength(4);
        NEIGHBORS.forEach((list, pt) => list.forEach(q => expect(NEIGHBORS[q]).toContain(pt)));
        // 線の本数は32（各正方形の8辺×3 と 真ん中を結ぶ線 4×2）
        expect(NEIGHBORS.reduce((n, list) => n + list.length, 0) / 2).toBe(32);
    });

    it('ミルは16本で、各点は2本ずつのミルに入る。3点は一直線上にある', () => {
        expect(MILLS).toHaveLength(16);
        MILLS_AT.forEach(list => expect(list).toHaveLength(2));
        MILLS.forEach(m => {
            const [a, b, c] = m.map(pt => COORDS[pt]);
            expect((b[0] - a[0]) * (c[1] - a[1])).toBe((b[1] - a[1]) * (c[0] - a[0]));
            // 隣り合う点どうしが線でつながっている
            expect(NEIGHBORS[m[0]]).toContain(m[1]);
            expect(NEIGHBORS[m[1]]).toContain(m[2]);
        });
    });
});

describe('ミルと取れる駒', () => {
    it('そろっているミルと、ミルの中の駒を見つける', () => {
        const board = boardOf({ a7: 1, d7: 1, g7: 1, d6: 2, d5: 2 });
        expect(formedMills(board)).toEqual([{ color: 1, pts: [ptOf('a7'), ptOf('d7'), ptOf('g7')] }]);
        expect(inMill(board, ptOf('d7'))).toBe(true);
        expect(inMill(board, ptOf('d6'))).toBe(false);
        expect(inMill(board, ptOf('a1'))).toBe(false);
    });

    it('置く・動かすでミルができるかを、盤を変えずに判定する。動かす駒は元の点を数えない', () => {
        const board = boardOf({ a7: 1, d7: 1 });
        expect(closesMill(board, ptOf('g7'), 1)).toBe(true);
        expect(closesMill(board, ptOf('g7'), 2)).toBe(false);
        expect(board[ptOf('g7')]).toBe(0);
        // d7 の駒が g7 へ動いても、d7 が空くのでミルにならない
        expect(closesMill(board, ptOf('g7'), 1, ptOf('d7'))).toBe(false);
        // 別の駒が g7 へ動けば、ミルになる
        const other = boardOf({ a7: 1, d7: 1, g4: 1 });
        expect(closesMill(other, ptOf('g7'), 1, ptOf('g4'))).toBe(true);
    });

    it('取れるのはミルの外の駒。相手の駒がすべてミルの中なら、どれでも取れる', () => {
        const mixed = boardOf({ a1: 2, d1: 2, g1: 2, b4: 2 });
        expect(removableFor(mixed, 2)).toEqual([ptOf('b4')]);
        const allMill = boardOf({ a1: 2, d1: 2, g1: 2 });
        expect(removableFor(allMill, 2).sort((x, y) => x - y)).toEqual([ptOf('g1'), ptOf('d1'), ptOf('a1')].sort((x, y) => x - y));
    });
});

describe('動かせる手と飛ぶ', () => {
    it('動かせるのは、線でつながった隣の空き点だけ', () => {
        const board = boardOf({ d7: 1, a7: 2, d6: 2 });
        expect(moveList(board, 1, false)).toEqual([{ from: ptOf('d7'), to: ptOf('g7') }]);
    });

    it('飛べるのは、手持ちがなく、盤の上の駒がちょうど3つのとき。飛ぶと空き点のすべてへ動かせる', () => {
        const three = boardOf({ a7: 1, g7: 1, d1: 1, b6: 2 });
        expect(isFlying(three, 0, 1)).toBe(true);
        expect(isFlying(three, 1, 1)).toBe(false);
        expect(isFlying(three, 0, 2)).toBe(false);
        expect(moveList(three, 1, true)).toHaveLength(3 * (24 - countOn(three, 1) - countOn(three, 2)));
        const four = boardOf({ a7: 1, g7: 1, d1: 1, a1: 1 });
        expect(isFlying(four, 0, 1)).toBe(false);
    });
});
