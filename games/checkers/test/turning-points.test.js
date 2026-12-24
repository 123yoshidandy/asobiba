import { describe, it, expect } from 'vitest';
import { createAnalysis } from '../public/js/turning-points.js';
import { judge, THRESHOLD } from '../public/js/turning-judge.js';
import { applyMove, legalMoves } from '../public/js/rules.js';

const run = (steps, judgeOne, threshold) => {
    const analysis = createAnalysis({ steps, judge: judgeOne, threshold });
    while (analysis.step());
    return analysis.marks;
};

describe('勝ちを逃した手', () => {
    it('印が付き、一番の手が分かる。結果は毎回同じ', () => {
        const sq = (r, c) => r * 8 + c;
        const board = Array(64).fill(0);
        board[sq(5, 2)] = 1;
        board[sq(5, 4)] = 1;
        board[sq(4, 3)] = 2;
        board[sq(2, 5)] = 2;
        const moves = legalMoves(board, 1);
        const single = moves.find(m => m.caps.length === 1);
        const position = { board, current: 0, redSeat: 0, ply: 0 };
        const next = { board: applyMove(board, single), ply: 1 };
        const expected = moves.find(m => m.caps.length === 2);
        const marks = run([position, next], judge, THRESHOLD);
        expect(marks).toHaveLength(1);
        expect(marks[0]).toMatchObject({ index: 0, kind: 'missedWin' });
        expect(marks[0].best).toEqual(expected);
        expect(run([position, next], judge, THRESHOLD)).toEqual(marks);
    });
});
