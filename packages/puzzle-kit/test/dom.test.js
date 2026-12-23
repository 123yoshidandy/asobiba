import { describe, it, expect } from 'vitest';
import { cellsBetween } from '../client/js/puzzles/common/dom.js';

describe('指の通ったマス（cellsBetween）', () => {
    it('同じマスの中の動きは、何も足さない', () => {
        expect(cellsBetween(0.2, 0.2, 0.8, 0.9)).toEqual([]);
    });

    it('まっすぐ何マスも進むと、間のマスが順に並ぶ', () => {
        expect(cellsBetween(0.5, 0.5, 3.5, 0.5)).toEqual([[1, 0], [2, 0], [3, 0]]);
        expect(cellsBetween(0.5, 2.5, 0.5, 0.5)).toEqual([[0, 1], [0, 0]]);
    });

    it('斜めのマスに届いたら、指が横切った側のマスを間に入れる', () => {
        expect(cellsBetween(0.5, 0.5, 1.9, 1.1)).toEqual([[1, 0], [1, 1]]);
        expect(cellsBetween(0.5, 0.5, 1.1, 1.9)).toEqual([[0, 1], [1, 1]]);
        expect(cellsBetween(1.5, 1.5, 0.1, 0.9)).toEqual([[0, 1], [0, 0]]);
    });

    it('どの向き・長さでも、となり合うマスだけを通って、終わりのマスに着く', () => {
        const points = [0.1, 0.5, 0.97, 1.5, 2.03, 3.5, 4.9];
        for (const x0 of points) for (const y0 of points) for (const x1 of points) for (const y1 of points) {
            let at = [Math.floor(x0), Math.floor(y0)];
            for (const cell of cellsBetween(x0, y0, x1, y1)) {
                expect(Math.abs(cell[0] - at[0]) + Math.abs(cell[1] - at[1])).toBe(1);
                at = cell;
            }
            expect(at).toEqual([Math.floor(x1), Math.floor(y1)]);
        }
    });
});
