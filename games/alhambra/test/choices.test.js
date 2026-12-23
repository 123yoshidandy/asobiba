import { describe, it, expect } from 'vitest';
import { placingKey, lastMove, totalThrough } from '../public/js/choices.js';

describe('画面の案内', () => {
    it('置く建物が替わると、鍵が替わる。置く段階でなければ空', () => {
        expect(placingKey({ phase: 'place', toPlace: [3, 5] })).not.toBe(placingKey({ phase: 'place', toPlace: [5] }));
        expect(placingKey({ phase: 'action', toPlace: [] })).toBe('');
        expect(placingKey({ phase: 'final', toPlace: [] })).toBe('');
    });

    it('直前のほかの人の出来事を出し、自分の行は出さない', () => {
        expect(lastMove(['CPU1がお金を取りました'], 'あなた')).toBe('CPU1がお金を取りました');
        expect(lastMove(['あなたがお金を取りました'], 'あなた')).toBe('');
        expect(lastMove([], 'あなた')).toBe('');
    });

    it('その回までの合計', () => {
        const rounds = [{ total: 3 }, { total: 10 }, { total: 20 }];
        expect(totalThrough(rounds, 0)).toBe(3);
        expect(totalThrough(rounds, 2)).toBe(33);
    });
});
