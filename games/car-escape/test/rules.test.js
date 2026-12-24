import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/car-escape/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('車の出口あけの決まり', () => {
    // 赤い車の前を、縦の長い車がふさいでいる
    const puzzle = { cars: [[2, 0, 2, 0], [0, 2, 3, 1]] };
    const start = type.initialState(puzzle);
    const move = (state, car, to) => type.applyInput(puzzle, state, { car, to });

    it('ほかの車は飛びこえられず、向きの外へは出られない', () => {
        expect(move(start, 0, 4)).toBe(start);
        expect(move(start, 1, 4)).toBe(start);
    });

    it('道をあけて右のはしまで出せば解け、1マス手前は解けていない', () => {
        const open = move(start, 1, 3);
        expect(type.check(puzzle, move(open, 0, 4)).solved).toBe(true);
        expect(type.check(puzzle, move(open, 0, 3)).solved).toBe(false);
    });

    it('車を飛びこえる手が混じった記録は、解けたとしない', () => {
        expect(type.check(puzzle, { moves: '04' }).solved).toBe(false);
    });
});
