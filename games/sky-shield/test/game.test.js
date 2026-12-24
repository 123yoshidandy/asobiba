import { describe, it, expect } from 'vitest';
import * as rules from '../public/js/game.js';
import { autoPlay } from './bot.js';

const run = (state, ticks) => { for (let i = 0; i < ticks && state.phase === 'play'; i++) rules.step(state); };

describe('町まもり', () => {
    it.each(rules.LEVELS)('%s：何も撃たないと、町が全滅して終わる', (level) => {
        const state = rules.createGame({ level, seed: 3 });
        run(state, 200000);
        expect(state.phase).toBe('over');
        expect(state.cleared).toBeUndefined();
        expect(state.houses.some(Boolean)).toBe(false);
    });

    it('爆風に入った火の玉は消えて、点が入る', () => {
        const state = rules.createGame({ seed: 1 });
        state.left = 1;
        state.next = 9999;
        state.meteors = [{ id: 9, x: 50, y: 50, vx: 0, vy: 0.1 }];
        rules.applyCommand(state, { type: 'fire', x: 50, y: 53 });
        run(state, 60);
        expect(state.meteors).toEqual([]);
        expect(state.score).toBe(25);
    });

    it('弾を使い切ると撃てない', () => {
        const state = rules.createGame({ seed: 1 });
        state.ammo = 1;
        expect(rules.applyCommand(state, { type: 'fire', x: 20, y: 20 })).toBe(true);
        expect(rules.applyCommand(state, { type: 'fire', x: 20, y: 20 })).toBe(false);
    });

    it.each(rules.LEVELS)('%s：狙って撃てば、先の波まで進める', (level) => {
        const state = autoPlay(level, 5);
        expect(state.phase).toBe('over');
        expect(state.wave).toBeGreaterThanOrEqual(4);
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
