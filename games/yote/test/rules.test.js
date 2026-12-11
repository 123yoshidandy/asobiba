import { describe, it, expect } from 'vitest';
import { CELLS, COLS, ROWS, COORDS, NEIGHBORS, JUMPS, ptName, ptOf, moveList, piecesOf, countOn } from '../public/js/rules.js';
import { boardOf } from './helpers.js';

describe('盤の形', () => {
    it('6列×5行の30マス。名前は a〜f・1〜5 で重ならず、名前からマスに戻せる', () => {
        expect([COLS, ROWS, CELLS]).toEqual([6, 5, 30]);
        const names = Array.from({ length: CELLS }, (_, pt) => ptName(pt));
        expect(new Set(names).size).toBe(30);
        names.forEach((name, pt) => expect(ptOf(name)).toBe(pt));
        expect(ptName(0)).toBe('a5');
        expect(ptName(5)).toBe('f5');
        expect(ptName(29)).toBe('f1');
        expect(ptOf('g1')).toBe(-1);
        expect(COORDS[ptOf('c3')]).toEqual([2, 2]);
    });

    it('隣は縦横だけ（角2・辺3・中4）で、行き来できる', () => {
        const degrees = NEIGHBORS.map(list => list.length);
        expect(degrees.filter(n => n === 2)).toHaveLength(4);
        expect(degrees.filter(n => n === 3)).toHaveLength(2 * (COLS - 2) + 2 * (ROWS - 2));
        expect(degrees.filter(n => n === 4)).toHaveLength((COLS - 2) * (ROWS - 2));
        NEIGHBORS.forEach((list, pt) => list.forEach(q => expect(NEIGHBORS[q]).toContain(pt)));
        expect(NEIGHBORS[ptOf('b4')]).not.toContain(ptOf('c3'));
    });

    it('跳び越しは、縦横に2マス先まで。越えるマスは隣、着くマスはその先', () => {
        JUMPS.forEach((list, pt) => list.forEach(([over, to]) => {
            expect(NEIGHBORS[pt]).toContain(over);
            expect(NEIGHBORS[over]).toContain(to);
            expect(COORDS[to][0] - COORDS[pt][0] === 0 || COORDS[to][1] - COORDS[pt][1] === 0).toBe(true);
        }));
        expect(JUMPS[ptOf('a5')]).toHaveLength(2);   // 角：下と右だけ
        expect(JUMPS[ptOf('c3')]).toHaveLength(4);
        expect(JUMPS[ptOf('b4')]).toHaveLength(2);   // 左と上は盤の外へ出てしまう
        expect(JUMPS[ptOf('b4')].map(([over, to]) => [ptName(over), ptName(to)])).toContainEqual(['c4', 'd4']);
    });
});

describe('動かせる手', () => {
    it('歩くのは、縦横に隣の空きマス。ななめには歩けない', () => {
        const board = boardOf({ c3: 1 });
        const moves = moveList(board, 1);
        expect(moves.map(m => ptName(m.to)).sort()).toEqual(['b3', 'c2', 'c4', 'd3']);
        moves.forEach(m => expect(m.over).toBeNull());
    });

    it('跳べるのは、隣の相手の駒のすぐ先が空きのとき。自分の駒・先が埋まっているとき・盤の外は跳べない', () => {
        const board = boardOf({ c3: 1, d3: 2, c4: 1, c2: 2, b3: 1 });
        const jumps = moveList(board, 1).filter(m => m.over !== null);
        // c3 は d3 を越えて e3 へ、c2 を越えて c1 へ。自分の駒（c4・b3）は越えない
        expect(jumps.map(m => `${ptName(m.from)}-${ptName(m.over)}-${ptName(m.to)}`).sort()).toEqual(['c3-c2-c1', 'c3-d3-e3']);
        // 先が埋まっていれば跳べない
        const blocked = boardOf({ c3: 1, d3: 2, e3: 2 });
        expect(moveList(blocked, 1).some(m => m.over !== null)).toBe(false);
        // 盤の端の駒は、盤の外へは跳べない
        const edge = boardOf({ e3: 1, f3: 2 });
        expect(moveList(edge, 1).some(m => m.over !== null)).toBe(false);
    });

    it('駒を数える', () => {
        const board = boardOf({ a5: 1, b5: 1, c5: 2 });
        expect(countOn(board, 1)).toBe(2);
        expect(piecesOf(board, 2)).toEqual([ptOf('c5')]);
    });
});
