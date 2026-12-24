import { describe, it, expect } from 'vitest';
import { mergeEvents, turnRuns } from '../public/js/game-view.js';

const line = (seq, seat, e, taken = []) => ({ seq, type: 'line', seat, e, taken });

describe('出来事の積み重ね', () => {
    it('新しい番号の出来事だけを足し、古い分は捨てる', () => {
        const first = mergeEvents([], [line(1, 0, 0), line(2, 1, 1)]);
        expect(mergeEvents(first, [line(2, 1, 1), line(3, 1, 2)]).map(e => e.seq)).toEqual([1, 2, 3]);
        expect(mergeEvents(first, [line(3, 1, 2)], 2).map(e => e.seq)).toEqual([2, 3]);
    });
});

describe('手番のまとまり', () => {
    it('同じ席が続けて引いた線と四角をまとめ、終局は別にする', () => {
        const runs = turnRuns([line(1, 0, 0), line(2, 1, 1, [0]), line(3, 1, 2, [1, 2]), line(4, 1, 3), line(5, 0, 4), { seq: 6, type: 'end', winners: [1] }]);
        expect(runs).toEqual([
            { seat: 0, edges: [0], boxes: [] },
            { seat: 1, edges: [1, 2, 3], boxes: [0, 1, 2] },
            { seat: 0, edges: [4], boxes: [] },
            { end: true, winners: [1] }
        ]);
    });
});
