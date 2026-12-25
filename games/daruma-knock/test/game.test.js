import { describe, it, expect } from 'vitest';
import * as rules from '../public/js/game.js';

const wait = (state, until) => {
    for (let i = 0; i < 5000 && state.phase === 'play' && !until(); i++) rules.step(state);
};
// 傾きが小さい瞬間に、ちょうどの強さで離す
function goodKnock(state, offset = 0) {
    wait(state, () => state.sub === 'aim');
    const { charge } = rules.RULES[state.level];
    const power = Math.min(1, Math.max(0, state.blocks[state.next] + offset));
    const hold = Math.round(power * charge);
    wait(state, () => Math.abs(rules.leanOf({ ...state, tick: state.tick + hold })) < 0.15);
    rules.applyCommand(state, { type: 'press' });
    for (let i = 0; i < hold; i++) rules.step(state);
    rules.applyCommand(state, { type: 'release' });
}

describe('だるま打ち', () => {
    it.each(rules.LEVELS)('%s：ちょうどの強さと時に打ち続けると、全部抜ける', (level) => {
        const state = rules.createGame({ level, seed: 5 });
        for (let i = 0; i < 20 && state.phase === 'play' && state.next < state.blocks.length; i++) goodKnock(state);
        wait(state, () => false);
        expect(state.won).toBe(true);
        expect(state.phase).toBe('over');
    });

    it('弱いと抜けず、強すぎると大きく傾く', () => {
        const weak = rules.createGame({ seed: 5 });
        goodKnock(weak, -0.5);
        expect([weak.last.kind, weak.next]).toEqual(['weak', 0]);
        const hard = rules.createGame({ seed: 5 });
        hard.blocks[0] = 0.3;
        goodKnock(hard, 0.6);
        expect(hard.last.kind).toBe('hard');
        expect(Math.abs(hard.tilt)).toBeGreaterThan(0.5);
    });

    it('強く打ち続けるか、弱いまま槌を使い切ると終わる', () => {
        for (const offset of [1, -1]) {
            const state = rules.createGame({ seed: 2 });
            for (let i = 0; i < 30 && state.phase === 'play'; i++) {
                goodKnock(state, offset);
                wait(state, () => state.sub === 'aim');
            }
            expect(state.phase).toBe('over');
        }
    });

    it('一時停止で、ためた強さを捨てる', () => {
        const state = rules.createGame({ seed: 1 });
        rules.applyCommand(state, { type: 'press' });
        rules.step(state);
        rules.applyCommand(state, { type: 'stop' });
        expect([state.held, state.swings]).toEqual([false, rules.createGame({ seed: 1 }).swings]);
    });
});

describe('記録からの再現', () => {
    it('同じ seed と操作で、同じ結果になる', () => {
        const state = rules.createGame({ seed: 21 });
        for (let i = 0; i < 4; i++) goodKnock(state);
        const again = rules.replay({ level: 'normal', seed: 21 }, state.log);
        while (again.tick < state.tick) rules.step(again);
        expect(again).toEqual(state);
    });

    it('途中の保存から続けられる', () => {
        const state = rules.createGame({ seed: 4 });
        goodKnock(state);
        const restored = rules.restore(JSON.parse(JSON.stringify(state)));
        expect(restored).toEqual(state);
    });
});
