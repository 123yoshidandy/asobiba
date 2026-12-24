import { describe, expect, it } from 'vitest';
import Game, { CRICKET_TARGETS, ownerOf } from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

const cpus = (n, seed) => new Game(Array.from({ length: n }, (_, i) => ({ name: `c${i}`, isCPU: true })), { seed, mode: 'territory' });

describe('陣取り', () => {
    for (const level of ['easy', 'normal', 'strong']) {
        it(`${level}：2〜4人の CPU が最後まで進み、数字の持ち主は1人だけ`, () => {
            for (const n of [2, 3, 4]) {
                const g = cpus(n, 100 + n);
                while (!g.isOver()) runCpuStep(g, PROFILES[level]);
                for (const t of CRICKET_TARGETS) expect(g.state.marks.filter(m => m[t] >= 3).length).toBeLessThanOrEqual(1);
                expect(g.state.scores).toEqual(g.players.map((_, i) => CRICKET_TARGETS.filter(t => ownerOf(g.state.marks, t) === i).length));
                const saved = g.persist();
                expect(Game.replay(saved.players, saved.options, saved.commands).state.result).toEqual(g.state.result);
            }
        });
    }

    it('取られた数字には、ほかの人の印が付かない', () => {
        const g = cpus(2, 1);
        const info = { number: 20, mult: 3 };
        expect(g.territoryHit(0, info)).toBe(3);
        expect(g.territoryHit(1, info)).toBe(0);
        expect(createGameView(g, 0).players[0].marks[20]).toBe(3);
    });
});
