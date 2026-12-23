import { describe, it, expect } from 'vitest';
import { takeShortage } from '../public/js/game.js';

describe('取るのに足りないコイン', () => {
    it('人物は費用と手番の人への1コイン、船は受け取るコインから払える', () => {
        expect(takeShortage({ kind: 'person', coins: 2, fee: 1, cost: 3 })).toBe(2);
        expect(takeShortage({ kind: 'person', coins: 4, fee: 1, cost: 3 })).toBe(0);
        expect(takeShortage({ kind: 'ship', coins: 0, fee: 1, income: 1 })).toBe(0);
        expect(takeShortage({ kind: 'ship', coins: 0, fee: 1, income: 0 })).toBe(1);
    });
});
