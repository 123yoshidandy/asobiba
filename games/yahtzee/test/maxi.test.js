import { describe, it, expect } from 'vitest';
import Game, { scoreFor, totalsOf, emptyScores, pointsFor, MAXI_CATEGORIES, CATEGORIES } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';

const cpus = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];
const none = [false, false, false, false, false, false];

describe('マキシ・ヤッツィー（サイコロ6個）', () => {
    it('役の点', () => {
        const check = (dice, category, points) => expect([category, scoreFor(dice, category)]).toEqual([category, points]);
        check([6, 6, 6, 6, 2, 1], 'onePair', 12);
        check([6, 6, 6, 6, 2, 1], 'twoPairs', 0);
        check([2, 2, 4, 4, 6, 6], 'threePairs', 24);
        check([5, 5, 5, 5, 5, 1], 'fiveKind', 25);
        check([1, 2, 3, 4, 5, 5], 'smallStraight', 15);
        check([2, 3, 4, 5, 6, 6], 'largeStraight', 20);
        check([1, 2, 3, 4, 5, 6], 'fullStraight', 21);
        check([3, 3, 3, 5, 5, 1], 'fullHouse', 19);
        check([3, 3, 3, 5, 5, 5], 'villa', 24);
        check([4, 4, 4, 4, 2, 2], 'tower', 20);
        check([4, 4, 4, 4, 4, 4], 'yahtzee', 100);
        check([4, 4, 4, 4, 4, 4], 'villa', 0);
    });

    it('上段は84点で+100。ヤッツィーボーナスはない', () => {
        const scores = { ...emptyScores(true), ones: 4, twos: 8, threes: 12, fours: 16, fives: 20, sixes: 24 };
        expect(totalsOf({ scores, yahtzeeBonus: 0 })).toEqual({ upper: 84, upperBonus: 100, lower: 0, yahtzeeBonus: 0, total: 184 });
        expect(pointsFor({ ...emptyScores(true), yahtzee: 100 }, [2, 2, 2, 2, 2, 2], 'chance')).toEqual({ points: 12, bonus: 0 });
    });

    it('使わなかった振り直しは、次の自分の手番に足される', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1, maxi: true });
        expect(game.dice).toHaveLength(6);
        expect(game.rounds).toBe(20);
        expect(game.applyCommand(0, { type: 'roll', keep: none })).toBe(true);
        expect(game.applyCommand(0, { type: 'score', category: 'chance' })).toBe(true);
        expect(game.players[0].saved).toBe(2);
        expect(game.rollsLeft).toBe(3);
        game.applyCommand(1, { type: 'roll', keep: none });
        game.applyCommand(1, { type: 'score', category: 'chance' });
        expect(game.rollsLeft).toBe(5);
        expect(createGameView(game, 0).rolls).toBe(5);
        expect(game.hasRolled()).toBe(false);
    });

    it('CPU どうしが最後まで進み、記録から再現できる。5個の遊び方は変わらない', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(cpus, { seed: 5, maxi: true });
            for (let n = 0; n < 500 && !game.isOver(); n++) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
            expect(game.isOver()).toBe(true);
            expect(MAXI_CATEGORIES.every(c => game.players[0].scores[c] !== null)).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).results()).toEqual(game.results());
        }
        const five = new Game(cpus, { seed: 5 });
        expect(five.options).toEqual({ seed: 5 });
        expect(Object.keys(five.players[0].scores)).toEqual(CATEGORIES);
        expect(five.dice).toHaveLength(5);
    });

    it('部屋の設定：マキシは1列だけ', () => {
        const settings = definition.settings.validate({ maxi: true, triple: true }, definition.settings.defaults());
        expect(settings).toMatchObject({ maxi: true, triple: false });
        const game = definition.create({ players: cpus, random: () => 0.5, settings });
        expect(game.columns).toBe(1);
        expect(definition.view(game, 0, {}).maxi).toBe(true);
    });
});
