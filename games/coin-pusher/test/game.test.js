import { describe, it, expect } from 'vitest';
import * as rules from '../public/js/game.js';
import { autoPlay } from './bot.js';

describe('木の実おしだし', () => {
    it('同じ seed では、並びが同じ', () => {
        expect(rules.createGame({ seed: 8 })).toEqual(rules.createGame({ seed: 8 }));
    });

    it.each(rules.LEVELS)('%s：持ち玉を使い切ると終わり、実は台の中に収まる', (level) => {
        const state = autoPlay(level, 3);
        expect(state.phase).toBe('over');
        expect(state.stock).toBe(0);
        expect(state.score).toBeGreaterThan(0);
        expect(state.items.length).toBeLessThanOrEqual(rules.MAX_ITEMS);
        for (const item of state.items) {
            expect(item.x).toBeGreaterThanOrEqual(rules.R);
            expect(item.x).toBeLessThanOrEqual(rules.W - rules.R);
            expect(item.y).toBeGreaterThan(rules.PUSHER.min);
            expect(item.y).toBeLessThanOrEqual(rules.FRONT);
        }
    });

    it('続けては落とせない', () => {
        const state = rules.createGame({ seed: 1 });
        expect(rules.applyCommand(state, { type: 'drop', x: 50 })).toBe(true);
        expect(rules.applyCommand(state, { type: 'drop', x: 50 })).toBe(false);
        expect(state.stock).toBe(rules.RULES.normal.stock - 1);
    });
});

describe('記録からの再現', () => {
    it('同じ seed と操作で、同じ結果になる', () => {
        const state = autoPlay('normal', 21);
        expect(rules.replay({ level: 'normal', seed: 21 }, state.log, state.tick)).toEqual(state);
    });

    it('途中の保存から続けられる', () => {
        const state = autoPlay('normal', 4, 900);
        expect(rules.restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    });
});
