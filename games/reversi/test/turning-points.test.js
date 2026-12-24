import { describe, it, expect } from 'vitest';
import { createAnalysis } from '../public/js/turning-points.js';
import { judge, THRESHOLD } from '../public/js/turning-judge.js';
import { applyMove } from '../public/js/rules.js';

const run = (steps, judgeOne, threshold) => {
    const analysis = createAnalysis({ steps, judge: judgeOne, threshold });
    while (analysis.step());
    return analysis.marks;
};

describe('勝ちを逃した手', () => {
    it('印が付き、一番の手が分かる。結果は毎回同じ', () => {
        const board = Array(64).fill(0);
        [0, 9, 18].forEach(sq => { board[sq] = 1; });
        [1, 10].forEach(sq => { board[sq] = 2; });
        const position = { board, color: 1, seat: 0, ply: 0, size: 8 };
        const next = { board: applyMove(board, 11, 1).board, ply: 1, lastMove: { sq: 11 } };
        const expected = 2;
        const marks = run([position, next], judge, THRESHOLD);
        expect(marks).toHaveLength(1);
        expect(marks[0]).toMatchObject({ index: 0, kind: 'missedWin' });
        expect(marks[0].best).toEqual(expected);
        expect(run([position, next], judge, THRESHOLD)).toEqual(marks);
    });
});
