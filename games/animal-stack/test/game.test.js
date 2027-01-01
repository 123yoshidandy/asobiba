import { describe, expect, it } from 'vitest';
import { ANIMALS } from '../public/js/animals.js';
import { animalAt, applyCommand, createGame, FALL_Y, MAX_X, settle, stacked, towerTop } from '../public/js/game.js';
import { ORIENTATIONS } from '../public/js/physics.js';

describe('形と向き', () => {
    it('どの面も、反時計回りの凸の多角形', () => {
        for (const animal of ANIMALS) {
            for (const p of animal.shape.parts) {
                p.forEach((a, i) => {
                    const b = p[(i + 1) % p.length];
                    const c = p[(i + 2) % p.length];
                    expect((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), animal.id).toBeGreaterThan(0);
                });
            }
        }
    });

    it('向きは 24 通りで、長さ 1', () => {
        expect(ORIENTATIONS).toHaveLength(24);
        for (const [c, s] of ORIENTATIONS) expect(c * c + s * s).toBeCloseTo(1, 12);
    });

    it('同じ動物は続けて出ず、シードで決まる', () => {
        for (let n = 1; n < 40; n++) expect(animalAt(5, n)).not.toBe(animalAt(5, n - 1));
        expect(animalAt(5, 7)).toBe(animalAt(5, 7));
    });
});

describe('落として積む', () => {
    it.each(ANIMALS.map((a, i) => [a.id, i]))('%s は、台の真ん中にまっすぐ置くと残る', (id, kind) => {
        let seed = 1;
        while (animalAt(seed, 0) !== kind) seed++;
        const game = createGame({ seed });
        applyCommand(game, { type: 'drop', x: 0, r: 0 });
        settle(game);
        expect(game.over).toBeNull();
        expect(stacked(game)).toBe(1);
        expect(towerTop(game)).toBeGreaterThan(10);
    });

    it('台の外に落とすと終わり。落としたほうが負け', () => {
        const game = createGame({ mode: 'two', seed: 3 });
        applyCommand(game, { type: 'drop', x: 0, r: 0 });
        settle(game);
        expect(game.turn).toBe(1);
        applyCommand(game, { type: 'drop', x: MAX_X, r: 0 });
        settle(game);
        expect(game.over).toEqual({ loser: 1 });
        expect(game.bodies[1].y).toBeLessThan(FALL_Y);
        expect(stacked(game)).toBe(1);
        expect(applyCommand(game, { type: 'drop', x: 0, r: 0 })).toBe(false);
    });

    it('動いている間と、おかしな操作は受け付けない', () => {
        const game = createGame({ seed: 1 });
        expect(applyCommand(game, { type: 'drop', x: 0.5, r: 0 })).toBe(false);
        expect(applyCommand(game, { type: 'drop', x: 0, r: 24 })).toBe(false);
        expect(applyCommand(game, { type: 'drop', x: 0, r: 0 })).toBe(true);
        expect(applyCommand(game, { type: 'drop', x: 0, r: 0 })).toBe(false);
    });

    it('静まったら、速さは 0', () => {
        const game = createGame({ seed: 2 });
        applyCommand(game, { type: 'drop', x: 10, r: 3 });
        settle(game);
        expect(game.moving).toBe(false);
        for (const b of game.bodies) expect([b.vx, b.vy, b.w]).toEqual([0, 0, 0]);
    });
});

describe('物理の結果', () => {
    it('同じ操作なら、積み上がった位置と向きは、いつも同じ値になる（記録の再現が変わらない）', () => {
        const game = createGame({ mode: 'two', seed: 8 });
        for (const [x, r] of [[0, 0], [18, 6], [-18, 12]]) {
            expect(applyCommand(game, { type: 'drop', x, r })).toBe(true);
            settle(game);
        }
        expect(game.over).toEqual({ loser: 0 });
        expect(game.height).toBe(121.00854869605591);
        expect(game.bodies.map(b => [b.x, b.y, b.c, b.s])).toEqual([
            [-3.024167811044611, 26.74468076264104, 0.9950433200040925, 0.09944240199851016],
            [93.53160871505214, 32.717715592401824, 0.597055999454916, -0.8021995596576273],
            [-167.62422714552622, -45.03129561780932, -0.9791698885625648, 0.203042678598305]
        ]);
    });
});
