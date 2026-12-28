import { describe, it, expect } from 'vitest';
import { placingKey, sinceMine, totalThrough } from '../public/js/choices.js';

describe('画面の案内', () => {
    it('置く建物が替わると、鍵が替わる。置く段階でなければ空', () => {
        expect(placingKey({ phase: 'place', toPlace: [3, 5] })).not.toBe(placingKey({ phase: 'place', toPlace: [5] }));
        expect(placingKey({ phase: 'action', toPlace: [] })).toBe('');
        expect(placingKey({ phase: 'final', toPlace: [] })).toBe('');
    });

    it('自分の前の手より後の相手の手を出し、自分が出る行は残す', () => {
        const logs = ['あなたがお金を取りました', 'CPU1が市場のあなたの前を通りました', 'CPU2がお金を取りました', 'CPU3がお金を取りました'];
        expect(sinceMine(logs, 'あなた', 2)).toEqual(['CPU1が市場のあなたの前を通りました', 'CPU3がお金を取りました']);
        expect(sinceMine(['あなたがお金を取りました'], 'あなた', 2)).toEqual([]);
        expect(sinceMine([], 'あなた', 2)).toEqual([]);
    });

    it('その回までの合計', () => {
        const rounds = [{ total: 3 }, { total: 10 }, { total: 20 }];
        expect(totalThrough(rounds, 0)).toBe(3);
        expect(totalThrough(rounds, 2)).toBe(33);
    });
});
