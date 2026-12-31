import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { CARDS } from '../public/js/data.js';
import { imagine, randomCommand } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const plotCards = Object.values(CARDS).filter(card => card.type === 'plot');

describe('CPU の試し打ち用のゲーム', () => {
    // 試し打ちでは、答えを覚えて使い回す。区画・水路・改良を置いたあとも、ルールの答えと同じになること
    it('区画の目標・置ける場所・灌漑の答えが、ルールの答えといつも同じ', () => {
        let done = 0;
        for (let seed = 1; seed <= 3; seed++) {
            const game = new Game([{ name: 'A' }, { name: 'B' }], { seed });
            const sim = imagine(game, game.current, seed);
            const random = createRandom(seed);
            for (let step = 0; step < 250 && !sim.isOver; step++) {
                const rules = name => (...args) => Game.prototype[name].apply(Object.assign(Object.create(Game.prototype), sim), args);
                expect(sim.plotSpots()).toEqual(rules('plotSpots')());
                expect(sim.irrigationSpots()).toEqual(rules('irrigationSpots')());
                for (const t of sim.plots()) expect(sim.isIrrigated(t.q, t.r)).toBe(rules('isIrrigated')(t.q, t.r));
                for (const card of plotCards) {
                    const answer = rules('plotDone')(card);
                    expect(sim.plotDone(card)).toBe(answer);
                    if (answer) done++;
                }
                expect(sim.applyCommand(sim.current, randomCommand(sim, random))).toBe(true);
            }
        }
        expect(done).toBeGreaterThan(100);
    });
});
