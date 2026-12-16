import { describe, it, expect } from 'vitest';
import {
    initialBoard, moveList, placeList, lineOf, phaseOf, isLegalPlace, isLegalMove, adjacent, ptName, ptOf,
    POSITIONS, CELLS, CENTER, PIECES, TOTAL, LINES, EDGES, NEIGHBORS, WHITE, BLACK
} from '../public/js/rules.js';
import { boardOf } from './helpers.js';

const names = (list) => list.map(m => `${ptName(m.from)}${ptName(m.to)}`).sort();

describe('盤の形', () => {
    it('3×3 の交点9つ。点の名前は 1〜9。点の位置は格子で、駒（盤の幅の 1/5）が重ならない', () => {
        expect(CELLS).toBe(9);
        expect(CENTER).toBe(4);
        expect(PIECES).toBe(4);
        expect(TOTAL).toBe(8);
        for (let pt = 0; pt < CELLS; pt++) expect(ptOf(ptName(pt))).toBe(pt);
        expect(POSITIONS[CENTER]).toEqual({ x: 50, y: 50 });
        expect(POSITIONS[0].x).toBeLessThan(POSITIONS[1].x);
        expect(POSITIONS[0].y).toBeLessThan(POSITIONS[3].y);
        for (const p of POSITIONS) {
            expect(p.x).toBeGreaterThan(10);
            expect(p.x).toBeLessThan(90);
        }
        expect(POSITIONS[1].x - POSITIONS[0].x).toBeGreaterThan(20);
    });

    it('線は、縦横の12本と、四隅と中央の斜め4本。辺の真ん中の点に斜めの線はない', () => {
        expect(EDGES).toHaveLength(16);
        expect(NEIGHBORS[CENTER]).toEqual([0, 1, 2, 3, 5, 6, 7, 8]);   // 中央はすべての点とつながる
        expect(NEIGHBORS[0]).toEqual([1, 3, 4]);                       // 隅：横・縦・斜め
        expect(NEIGHBORS[1]).toEqual([0, 2, 4]);                       // 辺の真ん中：斜めなし
        expect(adjacent(0, 4)).toBe(true);
        expect(adjacent(1, 3)).toBe(false);     // 辺の真ん中どうしは斜めにつながらない
        expect(adjacent(0, 8)).toBe(false);     // 隅から反対の隅へは、1手では行けない
    });

    it('並びは8本（横3・縦3・斜め2）', () => {
        expect(LINES).toHaveLength(8);
        const b = boardOf({ 1: 1, 5: 1, 9: 1 });
        expect(lineOf(b, WHITE)).toEqual([0, 4, 8]);
        expect(lineOf(b, BLACK)).toBeNull();
        expect(lineOf(boardOf({ 3: 2, 5: 2, 7: 2 }), BLACK)).toEqual([2, 4, 6]);
        expect(lineOf(boardOf({ 4: 1, 5: 1, 6: 1 }), WHITE)).toEqual([3, 4, 5]);
        expect(lineOf(boardOf({ 2: 1, 5: 1, 8: 1 }), WHITE)).toEqual([1, 4, 7]);
        // 3つ並んでも、一直線でなければ勝ちではない
        expect(lineOf(boardOf({ 1: 1, 2: 1, 4: 1 }), WHITE)).toBeNull();
        expect(lineOf(boardOf({ 2: 1, 4: 1, 6: 1 }), WHITE)).toBeNull();
    });
});

describe('置く', () => {
    it('はじめは空の盤。どの点にも置ける。置いたあとは置けない', () => {
        const b = initialBoard();
        expect(placeList(b)).toHaveLength(9);
        expect(phaseOf(b)).toBe('place');
        expect(isLegalPlace(b, 0)).toBe(true);
        b[0] = WHITE;
        expect(placeList(b)).toHaveLength(8);
        expect(isLegalPlace(b, 0)).toBe(false);
    });

    it('駒が8個になると動かす段階になる', () => {
        const seven = boardOf({ 1: 1, 2: 2, 3: 1, 4: 2, 5: 1, 6: 2, 7: 1 });
        expect(phaseOf(seven)).toBe('place');
        const eight = boardOf({ 1: 1, 2: 2, 3: 1, 4: 2, 5: 1, 6: 2, 7: 1, 8: 2 });
        expect(phaseOf(eight)).toBe('move');
        expect(isLegalPlace(eight, 8)).toBe(false);
    });
});

describe('動かせる手', () => {
    it('線でつながった隣の空き点へ動かせる。空きは1点だけなので、手は少ない', () => {
        // 空きは 8。8 につながるのは 5・7・9
        const b = boardOf({ 1: 1, 3: 1, 5: 1, 6: 1, 2: 2, 4: 2, 7: 2, 9: 2 });
        expect(phaseOf(b)).toBe('move');
        expect(names(moveList(b, WHITE))).toEqual(['58']);
        expect(names(moveList(b, BLACK))).toEqual(['78', '98']);
    });

    it('中央の駒は、空きがどこにあっても、そこへ動かせる（中央は全点とつながる）', () => {
        const b = boardOf({ 5: 1, 1: 1, 2: 1, 3: 1, 4: 2, 6: 2, 7: 2, 8: 2 });
        expect(names(moveList(b, WHITE)).filter(n => n.startsWith('5'))).toEqual(['59']);
        const c = boardOf({ 5: 1, 1: 2, 2: 2, 3: 1, 4: 1, 6: 2, 7: 2, 9: 1 });   // 空きは 8。8 につながるのは 5・7・9
        expect(names(moveList(c, WHITE))).toEqual(['58', '98']);
    });

    it('辺の真ん中の駒は、斜めに動けない。隅の駒は、斜めに中央へ動ける', () => {
        // 空きは 5（中央）
        const b = boardOf({ 1: 1, 2: 1, 3: 2, 4: 1, 6: 2, 7: 2, 8: 2, 9: 1 });
        expect(names(moveList(b, WHITE))).toEqual(['15', '25', '45', '95']);
        // 空きは 1。1 につながるのは 2・4・5。3 と 7 は届かない
        const c = boardOf({ 2: 2, 3: 1, 4: 1, 5: 2, 6: 1, 7: 2, 8: 1, 9: 2 });
        expect(names(moveList(c, WHITE))).toEqual(['41']);
        expect(names(moveList(c, BLACK))).toEqual(['21', '51']);
    });

    it('動かせない局面では、手がない。跳び越えはできない', () => {
        // 空きは 1。1 につながる 2・4・5 が白だけ。黒の 3 は、2 を跳び越えて 1 へは行けない
        const stuck = boardOf({ 2: 1, 4: 1, 5: 1, 9: 1, 3: 2, 6: 2, 7: 2, 8: 2 });
        expect(moveList(stuck, BLACK)).toEqual([]);
        expect(moveList(stuck, WHITE).length).toBeGreaterThan(0);
        expect(isLegalMove(stuck, BLACK, ptOf('3'), ptOf('1'))).toBe(false);
    });

    it('置く段階では動かせない', () => {
        const b = boardOf({ 1: 1, 2: 2 });
        expect(isLegalMove(b, WHITE, ptOf('1'), ptOf('4'))).toBe(false);
    });
});
