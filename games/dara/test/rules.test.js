import { describe, it, expect } from 'vitest';
import { CELLS, COLS, ROWS, COORDS, NEIGHBORS, ptName, ptOf, runsThrough, makesThree, makesFourOrMore, placeOptions, moveList, removableFor, formedLines } from '../public/js/rules.js';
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
        // ななめには隣り合わない
        expect(NEIGHBORS[ptOf('b4')]).not.toContain(ptOf('c3'));
        expect(NEIGHBORS[ptOf('b4')].sort((x, y) => x - y)).toEqual([ptOf('b5'), ptOf('a4'), ptOf('c4'), ptOf('b3')].sort((x, y) => x - y));
    });
});

describe('並びの長さと、取れる3つ', () => {
    it('置いたマスを通る横と縦の並びの長さを数える（動かす駒の元のマスは空きとして数える）', () => {
        const board = boardOf({ b3: 1, c3: 1, d4: 1, d2: 1, a3: 2 });
        // d3 に白があるとして：横は b3 c3 d3（3）、縦は d4 d3 d2（3）
        expect(runsThrough(board, ptOf('d3'), 1)).toBe(33);
        // d4 から d3 へ動くと、縦は d3 d2（2）
        expect(runsThrough(board, ptOf('d3'), 1, ptOf('d4'))).toBe(32);
        expect(board[ptOf('d3')]).toBe(0);
    });

    it('取れるのは、ちょうど3つのとき。4つ以上は数えない', () => {
        const three = boardOf({ b3: 1, c3: 1 });
        expect(makesThree(three, ptOf('d3'), 1)).toBe(true);
        const four = boardOf({ b3: 1, c3: 1, e3: 1 });
        expect(makesThree(four, ptOf('d3'), 1)).toBe(false); // b3 c3 d3 e3 の4つ
        expect(makesFourOrMore(four, ptOf('d3'), 1)).toBe(true);
        expect(makesFourOrMore(three, ptOf('d3'), 1)).toBe(false);
        // 相手の駒を挟むと切れる
        const cut = boardOf({ b3: 1, c3: 2, e3: 1 });
        expect(makesThree(cut, ptOf('d3'), 1)).toBe(false);
        // 縦でも
        const column = boardOf({ a5: 1, a4: 1 });
        expect(makesThree(column, ptOf('a3'), 1)).toBe(true);
        // 色が違えば、並びにならない
        expect(makesThree(three, ptOf('d3'), 2)).toBe(false);
    });

    it('動かす駒の元のマスは、並びに数えない', () => {
        const board = boardOf({ b3: 1, c3: 1, d3: 1 });
        // d3 の駒が d4 へ動いても、d4 では並ばない。c3 の駒が c4 へ動いても横の並びは切れる
        expect(makesThree(board, ptOf('d4'), 1, ptOf('d3'))).toBe(false);
        // e4 の駒が e3 へ動くと、b3 c3 d3 e3 の4つ（取れない）
        const four = boardOf({ b3: 1, c3: 1, d3: 1, e4: 1 });
        expect(makesThree(four, ptOf('e3'), 1, ptOf('e4'))).toBe(false);
    });

    it('いま盤にあるちょうど3つの並び（4つ以上は出さない）', () => {
        const board = boardOf({ a5: 1, b5: 1, c5: 1, a3: 2, a2: 2, a1: 2, d3: 1, e3: 1, f3: 1, c1: 1, c2: 1 });
        const lines = formedLines(board).map(l => ({ color: l.color, pts: l.pts.map(ptName) }));
        expect(lines).toContainEqual({ color: 1, pts: ['a5', 'b5', 'c5'] });
        expect(lines).toContainEqual({ color: 1, pts: ['d3', 'e3', 'f3'] });
        expect(lines).toContainEqual({ color: 2, pts: ['a3', 'a2', 'a1'] });
        expect(lines).toHaveLength(3);
        const four = boardOf({ a5: 1, b5: 1, c5: 1, d5: 1 });
        expect(formedLines(four)).toEqual([]);
    });
});

describe('置ける点と動かせる手', () => {
    it('4つ以上の並びができる点には置けない。3つ並びは置ける', () => {
        const board = boardOf({ b3: 1, c3: 1, d3: 1, a1: 2 });
        const options = placeOptions(board, 1);
        const names = options.map(m => ptName(m.pt));
        expect(names).not.toContain('a3');
        expect(names).not.toContain('e3');
        expect(names).toContain('f3'); // b3 c3 d3 とは離れている
        // 黒から見れば、白の並びは関係ない
        expect(placeOptions(board, 2).map(m => ptName(m.pt))).toContain('a3');
        // 置くとちょうど3つの点には three が付く
        const pair = boardOf({ b3: 1, c3: 1 });
        const opts = placeOptions(pair, 1);
        expect(opts.find(m => m.pt === ptOf('d3')).three).toBe(true);
        expect(opts.find(m => m.pt === ptOf('a3')).three).toBe(true);
        expect(opts.find(m => m.pt === ptOf('f1')).three).toBe(false);
    });

    it('どこに置いても4つ以上になるときだけは、空きのすべてに置ける', () => {
        // 横の1行（a〜f）の5つが白で、残りの1マスに置くと6つ。盤にはその1マスしか空きがない、という局面を作る
        const full = Array(CELLS).fill(2);
        for (let c = 0; c < 6; c++) full[c] = 1;
        full[ptOf('f5')] = 0; // 空きは f5 だけ。置くと上の行が6つ並ぶ
        expect(makesFourOrMore(full, ptOf('f5'), 1)).toBe(true);
        expect(placeOptions(full, 1).map(m => ptName(m.pt))).toEqual(['f5']);
    });

    it('動かせるのは、縦横に隣り合う空きマスだけ（ななめ・跳び越えは不可）', () => {
        const board = boardOf({ c3: 1, b3: 2, c4: 2 });
        expect(moveList(board, 1).map(m => ptName(m.to)).sort()).toEqual(['c2', 'd3']);
        expect(moveList(board, 2).map(m => `${ptName(m.from)}${ptName(m.to)}`)).toContain('b3a3');
    });

    it('取れる駒は、相手の駒のすべて', () => {
        const board = boardOf({ a1: 2, b1: 2, c1: 2, d1: 2, e5: 1 });
        expect(removableFor(board, 2).sort((x, y) => x - y)).toEqual([ptOf('a1'), ptOf('b1'), ptOf('c1'), ptOf('d1')].sort((x, y) => x - y));
        expect(removableFor(board, 1)).toEqual([ptOf('e5')]);
    });
});
