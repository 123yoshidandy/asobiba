import { describe, it, expect } from 'vitest';
import { stolenFromMe, wonByOrder } from '../public/js/game-view.js';

describe('取られた札と、同点の決め手', () => {
    const steal = { seq: 1, type: 'steal', seat: 1, target: 0, card: 5 };

    it('自分が次に何かするまで残り、当事者でなければ出ない', () => {
        expect(stolenFromMe({ you: 0, events: [steal, { type: 'turn', seat: 0 }] })).toEqual([steal]);
        expect(stolenFromMe({ you: 0, events: [steal, { type: 'drawDeck', seat: 0 }] })).toEqual([]);
        expect(stolenFromMe({ you: 2, events: [steal] })).toEqual([]);
    });

    it('上位が同点の終局を見分ける', () => {
        const players = [{ score: 40 }, { score: 40 }];
        expect(wonByOrder({ phase: 'end', endReason: 'target', winners: [1], players })).toBe(true);
        expect(wonByOrder({ phase: 'end', endReason: 'mermaids', winners: [1], players })).toBe(false);
    });
});
