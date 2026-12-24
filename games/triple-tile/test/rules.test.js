import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/triple-tile/index.js';
import { playedState } from '../public/js/puzzles/triple-tile/logic.js';
// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('三枚そろえの決まり', () => {
    const row = (kinds) => ({ tiles: kinds.map((kind, i) => [i * 2, 0, 0, kind]) });

    it('全部取り切れば解け、途中は解けていない', () => {
        const puzzle = row([0, 0, 0]);
        expect(type.check(puzzle, { moves: '000102' }).solved).toBe(true);
        expect(type.check(puzzle, { moves: '0001' }).solved).toBe(false);
    });

    it('置き場が7枚でいっぱいになると、それ以上は取れない', () => {
        const puzzle = row([0, 1, 2, 3, 4, 5, 6, 7]);
        let state = type.initialState(puzzle);
        for (let i = 0; i < 7; i++) state = type.applyInput(puzzle, state, { take: i });
        expect(playedState(puzzle, state).tray).toHaveLength(7);
        expect(type.applyInput(puzzle, state, { take: 7 })).toBe(state);
        expect(type.applyInput(puzzle, state, { back: true }).moves).toHaveLength(12);
    });

    it('同じ札を2回取った記録は、解けたとしない', () => {
        expect(type.check(row([0, 0, 0]), { moves: '000000' }).solved).toBe(false);
    });
});
