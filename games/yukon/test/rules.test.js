import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/yukon/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('ユーコンの決まり', () => {
    // ♠の A と 2 だけの小さな配り（ほかの札は組札に積んだ扱い）
    const puzzle = { ranks: 2, columns: [[1, 0], []], down: [0, 0] };

    it('全部の札を組札に積めば解け、途中は解けていない', () => {
        expect(type.check(puzzle, { moves: '01f00f' }).solved).toBe(true);
        expect(type.check(puzzle, { moves: '01f' }).solved).toBe(false);
    });

    it('組札は A から順で、いちばん上の札だけを積める', () => {
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { from: 0, index: 0, to: 'f' })).toBe(state);
        expect(type.check(puzzle, { moves: '00f' }).solved).toBe(false);
    });

    it('1つ大きい札でなければ重ねられず、空いた列へはいちばん大きい札だけ', () => {
        const deal = { ranks: 13, columns: [[0, 17], [20], [], [0 + 12, 25]], down: [0, 0, 0, 0] };
        const state = type.initialState(deal);
        // ♥5 は ♥8 に重ねられず、空いた列にも置けない
        expect(type.applyInput(deal, state, { from: 0, index: 1, to: 1 })).toBe(state);
        expect(type.applyInput(deal, state, { from: 0, index: 1, to: 2 })).toBe(state);
        // ♥K は置ける
        expect(type.applyInput(deal, state, { from: 3, index: 1, to: 2 }) === state).toBe(false);
    });
});
