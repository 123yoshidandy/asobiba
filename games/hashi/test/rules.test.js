import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/hashi/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('橋をかけろの決まり', () => {
    const line = (...numbers) => ({ width: numbers.length * 2 - 1, height: 1, islands: numbers.map((n, i) => [i * 2, n]) });
    const check = (puzzle, bridges) => type.check(puzzle, { bridges });

    it('どの島も数字どおりでつながれば解け、足りないと解けていない', () => {
        expect(check(line(1, 2, 1), [1, 1])).toEqual({ solved: true, errors: [] });
        expect(check(line(1, 2, 1), [1, 0]).solved).toBe(false);
    });

    it('数字より多い橋の島は、まちがい', () => {
        const result = check(line(1, 2, 1), [2, 1]);
        expect(result.solved).toBe(false);
        expect(result.errors).toContain(0);
        expect(result.errors).toContain(1);
    });

    it('数字が合っていても、2つに分かれていれば解けていない', () => {
        expect(check(line(1, 1, 1, 1), [1, 0, 1])).toEqual({ solved: false, errors: [0, 1, 2, 3] });
    });

    it('島をはさんだ先や、3本の橋はかけられない', () => {
        const puzzle = line(1, 2, 1);
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'bridge', a: 0, b: 2, count: 1 })).toBe(state);
        expect(type.applyInput(puzzle, state, { type: 'bridge', a: 0, b: 1, count: 3 })).toBe(state);
    });
});
