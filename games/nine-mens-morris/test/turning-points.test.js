import { describe, it, expect } from 'vitest';
import { createAnalysis } from '../public/js/turning-points.js';
import { judge, THRESHOLD } from '../public/js/turning-judge.js';
import { ptOf } from '../public/js/rules.js';

const run = (steps, judgeOne, threshold) => {
    const analysis = createAnalysis({ steps, judge: judgeOne, threshold });
    while (analysis.step());
    return analysis.marks;
};

describe('勝ちを逃した手', () => {
    it('印が付き、一番の手が分かる。結果は毎回同じ', () => {
        const board = Array(24).fill(0);
        ['a7', 'd7', 'g4', 'b2'].forEach(name => { board[ptOf(name)] = 1; });
        ['d5', 'e4', 'c3'].forEach(name => { board[ptOf(name)] = 2; });
        const position = { board, hands: [0, 0], current: 0, firstSeat: 0, step: 'move', ply: 40 };
        const after = [...board];
        after[ptOf('b2')] = 0;
        after[ptOf('d2')] = 1;
        const next = { board: after, ply: 41 };
        const expected = expect.objectContaining({ from: ptOf('g4'), to: ptOf('g7') });
        const marks = run([position, next], judge, THRESHOLD);
        expect(marks).toHaveLength(1);
        expect(marks[0]).toMatchObject({ index: 0, kind: 'missedWin' });
        expect(marks[0].best).toEqual(expected);
        expect(run([position, next], judge, THRESHOLD)).toEqual(marks);
    });
});
