import { describe, it, expect } from 'vitest';
import * as Board from '../public/js/board.js';

const ctx = (cash, sizes, cart) => ({
    view: { phase: 'buy', you: 0, turn: 0, actors: [0], last: null, sizes, bank: sizes.map(() => 25), players: [{ cash }] },
    can: true, sel: cart ? { cart } : {}, who: () => ''
});

describe('株の段の案内', () => {
    it('買える株がなければ、選べと言わない', () => {
        expect(Board.message(ctx(6000, [0, 0, 0, 0, 0, 0, 0]))).toBe('買える株はありません。「買わずに終える」を押してください');
        expect(Board.message(ctx(0, [3, 0, 0, 0, 0, 0, 0]))).toBe('買える株はありません。「買わずに終える」を押してください');
        expect(Board.message(ctx(6000, [3, 0, 0, 0, 0, 0, 0]))).toContain('株を3枚まで');
    });
});
