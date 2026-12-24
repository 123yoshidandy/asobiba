import { describe, it, expect } from 'vitest';
import * as rules from '../public/js/game.js';
import { autoPlay } from './bot.js';

describe('足場を跳ねて登る', () => {
    it('同じ seed では、足場の並びが同じ', () => {
        expect(rules.createGame({ seed: 8 })).toEqual(rules.createGame({ seed: 8 }));
    });

    it('指を置くまで、時間は進まない', () => {
        const state = rules.createGame({ seed: 1 });
        rules.step(state);
        expect(state.tick).toBe(0);
    });

    it.each(rules.LEVELS)('%s：足場を狙って寄せれば、目標の高さまで登れる', (level) => {
        for (let seed = 1; seed <= 5; seed++) {
            const state = autoPlay(level, seed, rules.RULES[level].target + 50);
            expect(state.score).toBeGreaterThanOrEqual(rules.RULES[level].target);
        }
    });

    it('何もしないで横へ外れると、落ちて終わる', () => {
        const state = rules.createGame({ seed: 2 });
        rules.applyCommand(state, { type: 'move', dx: 30 });
        for (let i = 0; i < 3000 && state.phase === 'play'; i++) rules.step(state);
        expect(state.phase).toBe('over');
    });

    it('左右の端はつながる', () => {
        expect(rules.wrapDelta(98 - 2)).toBe(-4);
        expect(rules.wrapDelta(2 - 98)).toBe(4);
    });
});

describe('記録からの再現', () => {
    it('同じ seed と操作で、同じ結果になる', () => {
        const state = autoPlay('normal', 21, 60);
        expect(rules.replay({ level: 'normal', seed: 21 }, state.log, state.tick)).toEqual(state);
    });

    it('途中の保存から続けられる', () => {
        const state = autoPlay('normal', 4, 20);
        expect(rules.restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    });
});
