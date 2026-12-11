import { describe, it, expect } from 'vitest';
import { CELLS, COLS, ROWS, COORDS, NEIGHBORS, WIN_SETS, PIECES, ptName, ptOf, winningSet, threatCells, placeOptions, moveList, countOn } from '../public/js/rules.js';
import { boardOf } from './helpers.js';

describe('盤の形', () => {
    it('5列×5行の25マス。名前は a〜e・1〜5 で重ならず、名前からマスに戻せる。駒は各自4個', () => {
        expect([COLS, ROWS, CELLS, PIECES]).toEqual([5, 5, 25, 4]);
        const names = Array.from({ length: CELLS }, (_, pt) => ptName(pt));
        expect(new Set(names).size).toBe(25);
        names.forEach((name, pt) => expect(ptOf(name)).toBe(pt));
        expect(ptName(0)).toBe('a5');
        expect(ptName(4)).toBe('e5');
        expect(ptName(24)).toBe('e1');
        expect(ptOf('f1')).toBe(-1);
        expect(COORDS[ptOf('c3')]).toEqual([2, 2]);
    });

    it('隣はななめを含む8方向（角3・辺5・中8）で、行き来できる', () => {
        const degrees = NEIGHBORS.map(list => list.length);
        expect(degrees.filter(n => n === 3)).toHaveLength(4);
        expect(degrees.filter(n => n === 5)).toHaveLength(12);
        expect(degrees.filter(n => n === 8)).toHaveLength(9);
        NEIGHBORS.forEach((list, pt) => list.forEach(q => expect(NEIGHBORS[q]).toContain(pt)));
        expect(NEIGHBORS[ptOf('b4')]).toContain(ptOf('c3'));
        expect(NEIGHBORS[ptOf('b4')]).not.toContain(ptOf('d4'));
    });
});

describe('勝ちの並び', () => {
    it('一直線は28（横10・縦10・ななめ8）、正方形は16、合わせて44', () => {
        const lines = WIN_SETS.filter(s => s.kind === 'line');
        expect(lines).toHaveLength(28);
        expect(WIN_SETS.filter(s => s.kind === 'square')).toHaveLength(16);
        // 一直線は、端から端へ等間隔
        lines.forEach(({ pts }) => {
            const [a, b, c, d] = pts.map(pt => COORDS[pt]);
            expect([b[0] - a[0], b[1] - a[1]]).toEqual([c[0] - b[0], c[1] - b[1]]);
            expect([c[0] - b[0], c[1] - b[1]]).toEqual([d[0] - c[0], d[1] - c[1]]);
        });
    });

    it('横・縦・ななめの4つ並びと、2×2の正方形が勝ち。3つや、途切れた4つは勝ちでない', () => {
        expect(winningSet(boardOf({ a5: 1, b5: 1, c5: 1, d5: 1 }), 1).kind).toBe('line');
        expect(winningSet(boardOf({ b5: 1, b4: 1, b3: 1, b2: 1 }), 1).kind).toBe('line');
        expect(winningSet(boardOf({ a5: 1, b4: 1, c3: 1, d2: 1 }), 1).kind).toBe('line');
        expect(winningSet(boardOf({ e5: 1, d4: 1, c3: 1, b2: 1 }), 1).kind).toBe('line');
        expect(winningSet(boardOf({ c3: 1, d3: 1, c2: 1, d2: 1 }), 1).kind).toBe('square');
        expect(winningSet(boardOf({ a5: 1, b5: 1, c5: 1 }), 1)).toBeNull();
        expect(winningSet(boardOf({ a5: 1, b5: 1, d5: 1, e5: 1 }), 1)).toBeNull(); // c5 が抜けている
        expect(winningSet(boardOf({ a5: 1, b4: 1, c3: 1, e1: 1 }), 1)).toBeNull();  // ななめが途切れている
        expect(winningSet(boardOf({ a5: 1, b5: 1, a4: 1, c4: 1 }), 1)).toBeNull();  // 正方形になっていない
        expect(winningSet(boardOf({ a5: 1, b5: 1, c5: 1, d5: 1 }), 2)).toBeNull();  // 色が違う
    });

    it('あと1つで勝ちになるマス（自分の駒が3つで、残りが空き）を数える', () => {
        const board = boardOf({ a5: 1, b5: 1, c5: 1, c3: 2 });
        expect(threatCells(board, 1)).toEqual([ptOf('d5')]);
        expect(threatCells(boardOf({ a5: 1, b5: 1, c5: 1, d5: 2 }), 1)).toEqual([]); // 相手の駒でふさがれている
        expect(threatCells(boardOf({ c3: 1, d3: 1, c2: 1 }), 1)).toEqual([ptOf('d2')]);
    });
});

describe('置ける所と動ける手', () => {
    it('置けるのは空きマスのすべて', () => {
        const board = boardOf({ a5: 1, e1: 2 });
        const list = placeOptions(board).map(m => m.pt);
        expect(list).toHaveLength(23);
        expect(list).not.toContain(ptOf('a5'));
    });

    it('動けるのは、隣（ななめを含む）の空きマスへ1マス。自分の駒だけ', () => {
        const board = boardOf({ a5: 1, b5: 2, b4: 2, a4: 2 });
        // 白の a5 は、隣の3マスがすべて埋まっていて動けない
        expect(moveList(board, 1)).toEqual([]);
        const open = boardOf({ c3: 1, d3: 2 });
        const moves = moveList(open, 1);
        expect(moves).toHaveLength(7);
        expect(moves.every(m => m.from === ptOf('c3') && m.to !== ptOf('d3'))).toBe(true);
        expect(moves.map(m => m.to)).toContain(ptOf('d4')); // ななめ
        expect(countOn(open, 1)).toBe(1);
    });
});
