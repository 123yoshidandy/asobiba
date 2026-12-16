import { describe, it, expect } from 'vitest';
import { initialBoard, moveList, mayEnterCenter, isLegalMove, ptName, ptOf, POSITIONS, CENTER, CELLS, RING, PIECES, ringNext, ringPrev, WHITE, BLACK } from '../public/js/rules.js';
import { boardOf } from './helpers.js';

const names = (list) => list.map(m => `${ptName(m.from)}${ptName(m.to)}`).sort();

describe('盤の形', () => {
    it('外周8点＋中央1点。外周は輪になり、点の名前は 1〜8 と「中」', () => {
        expect(CELLS).toBe(9);
        expect(RING).toBe(8);
        expect(ringNext(7)).toBe(0);
        expect(ringPrev(0)).toBe(7);
        expect(ptName(0)).toBe('1');
        expect(ptName(CENTER)).toBe('中');
        for (let pt = 0; pt < CELLS; pt++) expect(ptOf(ptName(pt))).toBe(pt);
    });

    it('点の位置：中央は真ん中、外周は半径が同じで、隣どうしの間隔が一定。駒（盤の幅の 1/5）が重ならない', () => {
        expect(POSITIONS[CENTER]).toEqual({ x: 50, y: 50 });
        const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        const gaps = Array.from({ length: RING }, (_, pt) => dist(POSITIONS[pt], POSITIONS[ringNext(pt)]));
        gaps.forEach(g => expect(Math.abs(g - gaps[0])).toBeLessThan(0.05));
        expect(gaps[0]).toBeGreaterThan(20);
        for (let pt = 0; pt < RING; pt++) {
            expect(Math.round(dist(POSITIONS[pt], POSITIONS[CENTER]))).toBe(36);
            expect(POSITIONS[pt].x).toBeGreaterThan(10);
            expect(POSITIONS[pt].x).toBeLessThan(90);
        }
        // 上半分が 1〜4（白）、下半分が 5〜8（黒）
        for (let pt = 0; pt < 4; pt++) expect(POSITIONS[pt].y).toBeLessThan(50);
        for (let pt = 4; pt < 8; pt++) expect(POSITIONS[pt].y).toBeGreaterThan(50);
    });

    it('はじめの並び：白が 1〜4、黒が 5〜8、中央は空き', () => {
        const b = initialBoard();
        expect(b.slice(0, 4)).toEqual([WHITE, WHITE, WHITE, WHITE]);
        expect(b.slice(4, 8)).toEqual([BLACK, BLACK, BLACK, BLACK]);
        expect(b[CENTER]).toBe(0);
        expect(b.filter(s => s === WHITE)).toHaveLength(PIECES);
    });
});

describe('動かせる手', () => {
    it('はじめは、相手の駒が隣にある駒（白の 1 と 4）だけが、中央へ動かせる。外周の隣は空いていない', () => {
        const b = initialBoard();
        expect(names(moveList(b, WHITE))).toEqual(['1中', '4中']);
        expect(names(moveList(b, BLACK))).toEqual(['5中', '8中']);
    });

    it('外周の駒は、前後の隣の空き点へ動かせる。ふさがっていれば動かせない', () => {
        const b = boardOf({ 1: 1, 2: 1, 3: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        // 空きは 4 と中央。白の 3 は 4 へ動かせる。白の 1 は隣の 8 が黒なので中央へ入れる。2 と 3 は両隣が味方か空きで、中央へ入れない
        expect(names(moveList(b, WHITE))).toEqual(['1中', '34']);
    });

    it('中央へ入れるのは、隣のどちらかが相手の駒のときだけ', () => {
        const b = boardOf({ 1: 1, 2: 1, 3: 1, 4: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        expect(mayEnterCenter(b, ptOf('1'), WHITE)).toBe(true);   // 隣の 8 が黒
        expect(mayEnterCenter(b, ptOf('2'), WHITE)).toBe(false);  // 両隣が白
        expect(mayEnterCenter(b, ptOf('3'), WHITE)).toBe(false);
        expect(mayEnterCenter(b, ptOf('4'), WHITE)).toBe(true);   // 隣の 5 が黒
        expect(isLegalMove(b, WHITE, ptOf('2'), CENTER)).toBe(false);
        expect(isLegalMove(b, WHITE, ptOf('4'), CENTER)).toBe(true);
        // 隣が空きだけで相手がいないときも入れない
        const c = boardOf({ 2: 1, 4: 2 });
        expect(mayEnterCenter(c, ptOf('2'), WHITE)).toBe(false);
    });

    it('中央の駒は、外周の空き点なら、どこへでも動かせる。中央が埋まっていれば入れない', () => {
        const b = boardOf({ 中: 1, 1: 1, 2: 2, 3: 2, 5: 2 });
        const fromCenter = moveList(b, WHITE).filter(m => m.from === CENTER).map(m => ptName(m.to));
        expect(fromCenter.sort()).toEqual(['4', '6', '7', '8']);
        expect(moveList(b, BLACK).some(m => m.to === CENTER)).toBe(false);
    });

    it('動かせない局面では、手がない', () => {
        const stuck = boardOf({ 1: 1, 2: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        expect(moveList(stuck, BLACK)).toEqual([]);
        expect(moveList(stuck, WHITE).length).toBeGreaterThan(0);
    });
});
