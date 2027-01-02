import { describe, it, expect } from 'vitest';
import { resultRows } from '../public/js/board.js';

const player = (id, spots, army) => ({ id, spots, army });

describe('結果の順位', () => {
    it('勝者でない人は、領地と兵の数が同じなら同じ順位にする', () => {
        const rows = resultRows({ winners: [2], players: [player(0, 0, 0), player(1, 3, 5), player(2, 9, 20), player(3, 0, 0)] });
        expect(rows.map(r => [r.seat, r.place])).toEqual([[2, 1], [1, 2], [0, 3], [3, 3]]);
    });

    it('勝者が2人なら、次の人は3位', () => {
        const rows = resultRows({ winners: [0, 1], players: [player(0, 5, 9), player(1, 5, 9), player(2, 2, 2)] });
        expect(rows.map(r => [r.seat, r.place])).toEqual([[0, 1], [1, 1], [2, 3]]);
    });
});
