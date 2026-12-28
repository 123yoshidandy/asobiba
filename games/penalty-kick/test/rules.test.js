import { describe, it, expect } from 'vitest';
import { createGame, judge, outcomeOf } from '../public/js/game.js';

describe('PK戦の勝ち負け', () => {
    // 'o' は得点、'x' は失敗。あなたから交互に蹴る
    const game = (results) => ({
        ...createGame(),
        kicks: [...results].map((r, i) => ({ by: i % 2 ? 'cpu' : 'you', result: r === 'o' ? 'goal' : 'save' }))
    });

    it('5本ずつの途中でも、逆転できなくなれば終わる', () => {
        expect(judge(game('oxox'))).toBeNull();
        expect(judge(game('oxoxox'))).toBe('you');
        expect(judge(game('xoxoxo'))).toBe('cpu');
    });

    it('5本で同点なら、両方が蹴り終えた本で決める', () => {
        const tie = 'oo'.repeat(5);
        expect(judge(game(tie))).toBeNull();
        expect(judge(game(tie + 'o'))).toBeNull();
        expect(judge(game(tie + 'ox'))).toBe('you');
        expect(judge(game(tie + 'xo'))).toBe('cpu');
    });

    it('20本ずつで同点なら引き分け', () => {
        expect(judge(game('oo'.repeat(19)))).toBeNull();
        expect(judge(game('oo'.repeat(20)))).toBe('draw');
        expect(outcomeOf(game('oo'.repeat(20))).won).toBe(false);
        expect(outcomeOf(game('oo'.repeat(20))).draw).toBe(true);
    });
});
