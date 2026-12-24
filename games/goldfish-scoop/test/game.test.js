import { describe, it, expect } from 'vitest';
import * as rules from '../public/js/game.js';

const steps = (state, n) => { for (let i = 0; i < n; i++) rules.step(state); };
const touch = (state, x, y, down) => rules.applyCommand(state, { type: 'touch', x, y, down });
// 近い魚の上に紙を入れて、すぐ上げる遊び方
function autoPlay(level, seed) {
    const state = rules.createGame({ level, seed });
    for (let i = 0; i < 500 && state.phase === 'play'; i++) {
        const fish = state.fish[i % state.fish.length];
        touch(state, fish.x, fish.y, true);
        steps(state, 6);
        if (state.input.down) touch(state, state.poi.x, state.poi.y, false);
        steps(state, 10);
    }
    return state;
}

describe('紙の傷み', () => {
    it('水につけている時間で傷み、つけたままだと破れる', () => {
        const state = rules.createGame({ seed: 1 });
        touch(state, 50, 50, true);
        steps(state, 60);
        expect(rules.paperLeft(state)).toBeLessThan(1);
        steps(state, 2000);
        expect(state.pois).toBe(rules.POIS - 1);
    });

    it('速く動かすと、ゆっくりより傷む', () => {
        const damage = (to) => {
            const state = rules.createGame({ seed: 1 });
            touch(state, 10, 10, true);
            touch(state, to, to, true);
            steps(state, 30);
            // 破れて替えた紙の分も数える
            return (rules.POIS - state.pois) * 1000 + state.damage;
        };
        expect(damage(90)).toBeGreaterThan(damage(14));
    });

    it('重い魚ほど、引き上げで傷む', () => {
        expect(rules.liftDamage(5)).toBeGreaterThan(rules.liftDamage(1) * 2);
    });

    it('紙の中の魚をすくうと、点と匹数が増え、水そうは減らない', () => {
        const state = rules.createGame({ seed: 2 });
        const fish = state.fish[0];
        const count = state.fish.length;
        state.fish.slice(1).forEach((f) => Object.assign(f, { x: fish.x < 50 ? 95 : 5, y: fish.y < 65 ? 125 : 5 }));
        touch(state, fish.x, fish.y, true);
        touch(state, fish.x, fish.y, false);
        expect(state.caught).toBe(1);
        expect(state.score).toBe(1);
        expect(state.fish).toHaveLength(count);
    });

    it.each(rules.LEVELS)('%s：紙がなくなると終わる', (level) => {
        const state = autoPlay(level, 5);
        expect(state.phase).toBe('over');
        expect(state.pois).toBe(0);
    });
});

describe('記録からの再現', () => {
    it('同じ seed と操作で、同じ結果になる', () => {
        const state = autoPlay('normal', 8);
        const again = rules.replay({ level: 'normal', seed: 8 }, state.log);
        while (again.tick < state.tick && again.phase === 'play') rules.step(again);
        expect(again).toEqual(state);
    });

    it('途中の保存は、紙を上げた状態で続きになる', () => {
        const state = rules.createGame({ seed: 4 });
        touch(state, 30, 30, true);
        steps(state, 5);
        const restored = rules.restore(JSON.parse(JSON.stringify(state)));
        expect(restored.input.down).toBe(false);
        expect(restored.caught).toBe(0);
    });
});
