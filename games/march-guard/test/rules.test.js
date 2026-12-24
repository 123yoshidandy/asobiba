import { describe, it, expect } from 'vitest';
import { CANNON_Y, LINE, ENEMY, createGame, step } from '../public/js/game.js';

describe('隊列撃ちの命と終わり', () => {
    const bomb = (state) => ({ x: state.x, y: CANNON_Y - 3 });
    const far = { c: 0, r: 0, x: 60, y: 60 };

    it('弾に当たると命が1つ減り、直後は続けて当たらない', () => {
        const state = createGame();
        state.bombs = [bomb(state)];
        step(state);
        expect([state.lives, state.phase]).toEqual([2, 'play']);
        state.bombs = [bomb(state)];
        step(state);
        expect(state.lives).toBe(2);
    });

    it('命がなくなると負けで、命の点は入らない', () => {
        const state = createGame();
        Object.assign(state, { lives: 1, score: 100, bombs: [bomb(state)] });
        step(state);
        expect([state.phase, state.cleared, state.score]).toEqual(['over', false, 100]);
    });

    it('隊列が赤い線まで下りると、命があっても負け', () => {
        const state = createGame();
        state.enemies = [{ c: 0, r: 0, x: 180, y: LINE - ENEMY.h / 2 }];
        state.walk = 100;
        step(state);
        expect([state.phase, state.cleared, state.invaded, state.lives]).toEqual(['over', false, true, 3]);
    });

    it('最後の敵を倒したのと同時に命がなくなると、負け', () => {
        const state = createGame();
        Object.assign(state, { lives: 1, wave: 3, walk: 100 });
        state.enemies = [{ ...far }];
        state.bullets = [{ x: far.x, y: far.y + 6 }];
        state.bombs = [bomb(state)];
        step(state);
        expect([state.enemies.length, state.phase, state.cleared]).toEqual([0, 'over', false]);
    });

    it('上の列の敵ほど点が高い', () => {
        for (const [r, points] of [[0, 40], [3, 10]]) {
            const state = createGame({ level: 'normal' });
            state.walk = 100;
            state.enemies = [{ c: 0, r, x: 60, y: 60 }, { c: 1, r, x: 300, y: 60 }];
            state.bullets = [{ x: 60, y: 66 }];
            step(state);
            expect(state.score).toBe(points);
        }
    });

    it('隊列を倒すと、間をおいて、少し下がった次の隊列が出る', () => {
        const state = createGame();
        const top = Math.min(...state.enemies.map(e => e.y));
        state.enemies = [];
        step(state);
        expect([state.wave, state.phase]).toEqual([1, 'play']);
        for (let i = 0; i < 90; i++) step(state);
        expect(state.wave).toBe(2);
        expect(state.enemies).toHaveLength(28);
        expect(Math.min(...state.enemies.map(e => e.y))).toBeGreaterThan(top);
    });
});
