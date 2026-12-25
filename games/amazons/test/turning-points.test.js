import { describe, it, expect } from 'vitest';
import { createAnalysis } from '../public/js/turning-points.js';
import * as judge from '../public/js/turning-judge.js';

const at = (row, col) => row * 8 + col;

describe('分かれ目の手', () => {
    // 白の女王は右上の1マスしか空きがなく、朱はそこへ矢を撃てば勝てる
    const board = Array(64).fill(3);
    for (let c = 2; c <= 6; c++) board[at(0, c)] = 0;
    for (let c = 1; c <= 3; c++) board[at(7, c)] = 0;
    board[at(0, 1)] = 1;
    board[at(7, 0)] = 1;
    board[at(0, 7)] = 2;
    const before = { ply: 0, board, size: 8, current: 0, firstSeat: 0 };

    const analyze = (lastMove) => {
        const analysis = createAnalysis({
            steps: [before, { ply: 1, lastMove }],
            threshold: judge.THRESHOLD,
            judge: (from, to) => judge.judgeAt(judge.turningInfo(from, to))
        });
        while (analysis.step()) { /* 1手ずつ */ }
        return analysis.marks;
    };

    it('閉じ込める手を逃すと選ばれる', () => {
        const marks = analyze({ from: at(7, 0), to: at(7, 1), arrow: at(7, 2) });
        expect(marks).toHaveLength(1);
        expect(marks[0]).toMatchObject({ kind: 'missedWin', arrow: at(0, 6) });
    });

    it('閉じ込める手を打てば選ばれない', () => {
        expect(analyze({ from: at(0, 1), to: at(0, 5), arrow: at(0, 6) })).toEqual([]);
    });
});
