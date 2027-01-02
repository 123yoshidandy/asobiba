import { describe, it, expect } from 'vitest';
import * as Board from '../public/js/board.js';

const ctx = (moves) => ({ view: { phase: 'white', moves, dice: { white: [1, 1] } }, can: true, who: () => '' });

describe('白の和の段の案内', () => {
    it('付けられる所がなければ、選べと言わない', () => {
        expect(Board.message(ctx([]))).toBe('白の和 2 を付けられる所はありません。「付けない」を押してください');
        expect(Board.message(ctx([{ row: 0, num: 2 }]))).toBe('白の和 2 を付ける色を選びます');
    });
});
