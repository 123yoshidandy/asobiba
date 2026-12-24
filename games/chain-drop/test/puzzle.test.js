import { describe, it, expect } from 'vitest';
import { PUZZLES } from '../public/js/puzzle-list.js';
import { PUZZLE_LEVELS, boardFromRows, pairFromText, playPuzzle, solve, shiftMove, turnMove } from '../public/js/puzzle.js';
import { findGroups } from '../public/js/game.js';

describe('連鎖の問題', () => {
    it.each(PUZZLE_LEVELS)('%s：10問以上あり、答えどおりに置くと全部消え、手数より少なくは消せない', (level) => {
        expect(PUZZLES[level].length).toBeGreaterThanOrEqual(10);
        for (const problem of PUZZLES[level]) {
            expect(findGroups(boardFromRows(problem.rows))).toEqual([]);
            const done = playPuzzle(problem, problem.answer);
            expect(done.cleared).toBe(true);
            expect(done.moves).toHaveLength(problem.pairs.length);
            expect(solve(boardFromRows(problem.rows), problem.pairs.slice(0, -1).map(pairFromText))).toBeNull();
        }
    });

    it('合わない手の保存は手前で止まり、左右と回転は盤からはみ出さない', () => {
        const problem = PUZZLES.easy[0];
        expect(playPuzzle(problem, [[9, 0]]).moves).toEqual([]);
        expect(playPuzzle(problem, 'x').moves).toEqual([]);
        expect(shiftMove({ x: 0, rot: 3 }, -1)).toEqual({ x: 1, rot: 3 });
        expect(turnMove({ x: 5, rot: 0 }, 1)).toEqual({ x: 4, rot: 1 });
    });
});
