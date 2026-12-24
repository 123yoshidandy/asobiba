import { describe, it, expect } from 'vitest';
import { createAnalysis } from '../public/js/turning-points.js';
import { judge, THRESHOLD } from '../public/js/turning-judge.js';

const run = (steps, judgeOne, threshold) => {
    const analysis = createAnalysis({ steps, judge: judgeOne, threshold });
    while (analysis.step());
    return analysis.marks;
};

describe('勝ちを逃した手', () => {
    it('印が付き、一番の手が分かる。結果は毎回同じ', () => {
        const board = Array(64).fill(0);
        board[8] = 1;
        board[55] = 1;
        board[1] = 2;
        const position = { board, size: 8, current: 0, orangeSeat: 0, ply: 0 };
        const next = { ply: 1, lastMove: { from: 55, to: 47 } };
        const expected = expect.objectContaining({ from: 8 });
        const marks = run([position, next], judge, THRESHOLD);
        expect(marks).toHaveLength(1);
        expect(marks[0]).toMatchObject({ index: 0, kind: 'missedWin' });
        expect(marks[0].best).toEqual(expected);
        expect(run([position, next], judge, THRESHOLD)).toEqual(marks);
    });
});
