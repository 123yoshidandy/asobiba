import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/magnet-poles/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('磁石の向きの決まり', () => {
    // 横向きの板が2枚
    const puzzle = { width: 2, height: 2, pairs: [1, 0, 3, 2], rows: [[1, 1], [1, 1]], cols: [[1, 1], [1, 1]] };
    const free = { ...puzzle, rows: [[-1, -1], [-1, -1]], cols: [[-1, -1], [-1, -1]] };
    const check = (p, values) => type.check(p, { values });

    it('数も極も合えば解け、途中や1枚違う盤は解けていない', () => {
        expect(check(puzzle, [1, 2, 2, 1])).toEqual({ solved: true, errors: [] });
        expect(check(puzzle, [1, 2, 0, 0]).solved).toBe(false);
        expect(check(puzzle, [1, 2, 3, 3]).solved).toBe(false);
    });

    it('同じ極の隣り合いだけ、数の多すぎだけでも、まちがいを示す', () => {
        expect(check(free, [1, 2, 1, 2]).errors).toEqual([0, 1, 2, 3]);
        expect(check({ ...free, cols: [[-1, -1], [-1, 0]] }, [1, 2, 0, 0]).errors).toEqual([1]);
    });

    it('板の片方を決めると、もう片方も組になる', () => {
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 0, value: 1 }).values).toEqual([1, 2, 0, 0]);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 3, value: 3 }).values).toEqual([0, 0, 3, 3]);
    });
});
