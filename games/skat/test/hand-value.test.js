// ハンドの最低の値と、負けの点の式
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import { handValueRange, scoreDeal } from '../public/js/game.js';
import { lossText } from '../public/js/ui.js';

const hand = ['JD', 'AC', 'TC', 'KC', 'AS', 'TS', 'AH', 'TH', 'AD', '7D'];

describe('ハンドの値', () => {
    it('伏せた2枚の上のジャックで下がる場合の値を、最低にする', () => {
        expect(handValueRange('G', hand).min).toBe(72);
        expect(handValueRange('G', hand).max).toBe(120);
        expect(handValueRange('N', hand)).toEqual({ min: 35, max: 35 });
    });
});

describe('負けの点の式', () => {
    const text = (input) => lossText({ game: input.game, bid: input.bid, result: scoreDeal(input) });

    it('ふつうの負けは値の2倍、過大ビッドはビッド以上の基本の点の倍数の2倍', () => {
        const base = { game: 'C', hand: false, spitzenCount: 1, points: 70, tricks: 6 };
        expect(text({ ...base, bid: 18, points: 40 })).toBe('負け：24 × 2 ＝ −48');
        expect(text({ ...base, bid: 27 })).toBe('負け：36 × 2 ＝ −72（36 は、ビッド 27 以上の 12 の倍数）');
    });
});
