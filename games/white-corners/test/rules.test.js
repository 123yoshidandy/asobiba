import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/white-corners/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('三角と白い四角の決まり', () => {
    const white = { width: 2, height: 2, cells: [-2, -2, -2, -2] };
    const check = (puzzle, values) => type.check(puzzle, { values });

    it('ななめの長方形ができれば解け、1マス足りない・違うと解けていない', () => {
        // 四すみを三角にすると、白はひし形（ななめの正方形）
        expect(check(white, [1, 2, 4, 3]).solved).toBe(true);
        expect(check(white, [1, 2, 4, 0]).solved).toBe(false);
        expect(check(white, [1, 2, 4, 5]).solved).toBe(false);
        expect(check(white, [1, 2, 4, 1]).solved).toBe(false);
    });

    it('数字は、となりの三角の数。多くても足りなくても解けていない', () => {
        const zero = { width: 3, height: 1, cells: [-2, 0, -2] };
        const one = { width: 3, height: 1, cells: [-2, 1, -2] };
        expect(check(zero, [0, 0, 0]).solved).toBe(true);
        expect(check(zero, [1, 0, 0]).errors).toContain(1);
        expect(check(one, [5, 0, 5]).solved).toBe(false);
        expect(check(one, [5, 0, 5]).errors).toContain(1);
    });

    it('黒いマスは変えられない', () => {
        const puzzle = { width: 3, height: 1, cells: [-2, 1, -1] };
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 1, value: 1 })).toBe(state);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 2, value: 1 })).toBe(state);
    });
});
