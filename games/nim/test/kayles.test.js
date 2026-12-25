import { describe, it, expect } from 'vitest';
import Game, { KAYLES_PINS } from '../public/js/game.js';
import { kaylesValue, kaylesSum, segmentsOf, winningMoves } from '../public/js/nim-math.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('ケイレス', () => {
    it('グランディ数と、勝てる手', () => {
        expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(kaylesValue)).toEqual([0, 1, 2, 3, 1, 4, 3, 2, 1, 4, 2, 6, 4]);
        expect(segmentsOf([1, 1, 0, 1, 0, 0, 1, 1, 1])).toEqual([2, 1, 3]);
        for (const move of winningMoves(Array(13).fill(1), { kayles: true })) {
            expect(kaylesSum(Array(13).fill(1).map((v, i) => (i >= move.pile && i < move.pile + move.count ? 0 : v)))).toBe(0);
        }
    });

    it('1本か、隣り合う2本だけ倒せる。倒せなくなった人の負け', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1, rule: 'kayles', limit: 3 });
        expect(game.options.limit).toBe(0);
        expect(game.piles).toEqual(Array(KAYLES_PINS).fill(1));
        expect(game.applyCommand(0, { type: 'take', pile: 0, count: 3 })).toBe(false);
        expect(game.applyCommand(0, { type: 'take', pile: 6, count: 1 })).toBe(true);
        expect(game.applyCommand(1, { type: 'take', pile: 5, count: 2 })).toBe(false);
        expect(createGameView(game, 0).kayles).toBe(true);
    });

    it('CPU どうしが最後まで進み、記録から再現できる', () => {
        for (const layout of ['standard', 'random']) {
            for (const level of ['easy', 'normal', 'strong']) {
                const game = new Game(players, { seed: 7, rule: 'kayles', layout });
                for (let n = 0; n < 40 && !game.isOver(); n++) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
                expect(game.isOver()).toBe(true);
                const saved = JSON.parse(JSON.stringify(game.persist()));
                expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
            }
        }
    });

    it('部屋の設定で選べる', () => {
        const settings = definition.settings.validate({ rule: 'kayles' }, definition.settings.defaults());
        const game = definition.create({ players, random: () => 0.5, settings });
        expect(game.piles).toHaveLength(KAYLES_PINS);
        expect(definition.view(game, 0, {}).kayles).toBe(true);
    });
});
