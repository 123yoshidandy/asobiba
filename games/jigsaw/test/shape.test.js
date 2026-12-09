import { describe, it, expect } from 'vitest';
import { createCut, piecePath, hEdgePath, vEdgePath, pieceBox, PIC_W, PIC_H, PAD } from '../public/js/shape.js';

// 輪郭の文字列を、点の列にする（M の始点と、C の制御点・終点）
const points = (path) => [...path.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m => [Number(m[1]), Number(m[2])]);
// 輪郭を、上・右・下・左の辺（それぞれ始点＋6本の曲線＝19点）に分ける。始点は上の辺の最初の点
const sides = (path) => {
    const all = points(path);
    const take = (from, n) => all.slice(from, from + n);
    return { top: take(0, 19), right: take(18, 19), bottom: take(36, 19), left: take(54, 19) };
};
const key = (p) => `${p[0]},${p[1]}`;

describe('ピースの切り口', () => {
    it('同じシードなら、同じ形になる', () => {
        const a = createCut({ seed: 12345, cols: 6, rows: 4 });
        const b = createCut({ seed: 12345, cols: 6, rows: 4 });
        for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) expect(piecePath(a, r, c)).toBe(piecePath(b, r, c));
        const other = createCut({ seed: 12346, cols: 6, rows: 4 });
        expect(piecePath(other, 1, 1)).not.toBe(piecePath(a, 1, 1));
    });

    it('縁はまっすぐ、中の辺にはでこぼこがある', () => {
        const cut = createCut({ seed: 1, cols: 4, rows: 3 });
        expect(cut.hEdges[0].every(e => e === null)).toBe(true);
        expect(cut.hEdges[3].every(e => e === null)).toBe(true);
        expect(cut.vEdges.every(row => row[0] === null && row[4] === null)).toBe(true);
        expect(cut.hEdges[1].every(e => e && (e.dir === 1 || e.dir === -1))).toBe(true);
    });

    it('隣のピースの辺は、ぴったり噛み合う（同じ点を、逆向きになぞる）', () => {
        for (const seed of [1, 2, 3, 99, 4242]) {
            const cut = createCut({ seed, cols: 8, rows: 6 });
            for (let r = 0; r < 6; r++) {
                for (let c = 0; c < 8; c++) {
                    const mine = sides(piecePath(cut, r, c));
                    if (c < 7) {
                        const next = sides(piecePath(cut, r, c + 1));
                        expect(mine.right.map(key)).toEqual(next.left.map(key).reverse());
                    }
                    if (r < 5) {
                        const below = sides(piecePath(cut, r + 1, c));
                        expect(mine.bottom.map(key)).toEqual(below.top.map(key).reverse());
                    }
                }
            }
        }
    });

    it('辺の道筋は、輪郭の辺と同じ（盤の線に使う）', () => {
        const cut = createCut({ seed: 7, cols: 4, rows: 3 });
        const top = piecePath(cut, 1, 2).slice(0, hEdgePath(cut, 1, 2).length);
        expect(top).toBe(hEdgePath(cut, 1, 2));
        const right = points(vEdgePath(cut, 1, 3));
        expect(right).toEqual(sides(piecePath(cut, 1, 2)).right);
    });

    it('でっぱりは、描く枠（PAD）に収まる', () => {
        const cut = createCut({ seed: 5, cols: 12, rows: 8 });
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 12; c++) {
                const box = pieceBox(cut, r, c);
                for (const [x, y] of points(piecePath(cut, r, c))) {
                    expect(x).toBeGreaterThanOrEqual(box.x - 0.01);
                    expect(x).toBeLessThanOrEqual(box.x + box.w + 0.01);
                    expect(y).toBeGreaterThanOrEqual(box.y - 0.01);
                    expect(y).toBeLessThanOrEqual(box.y + box.h + 0.01);
                }
            }
        }
        expect(PAD).toBeGreaterThan(0.3);
    });

    it('全部のピースで、絵の全体（400×300）を過不足なく分ける', () => {
        const cut = createCut({ seed: 9, cols: 6, rows: 4 });
        expect(cut.cw * 6).toBeCloseTo(PIC_W, 6);
        expect(cut.ch * 4).toBeCloseTo(PIC_H, 6);
        expect(cut.cell).toBe(Math.max(cut.cw, cut.ch));
        const first = points(piecePath(cut, 0, 0))[0];
        expect(first).toEqual([0, 0]);
        const last = points(piecePath(cut, 3, 5)).slice(-19, -18)[0];
        expect(last).toBeTruthy();
    });
});
