import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { nineProgress, scoreNineGame } from '../public/js/scoring.js';
import { simulateThrow, ALL_STANDING, ALL_NINE, NINE_LAYOUT } from '../public/js/physics.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

const cpus = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];

describe('ナインピン', () => {
    it('1フレーム2投。9本か赤だけ残しで終わり、ボーナスは足さない', () => {
        const score = scoreNineGame([9, 3, 6, 12, 5, 7, 0, 4]);
        expect(score.frames.slice(0, 5).map(f => f.score)).toEqual([9, 9, 12, 12, 4]);
        expect(score.frames.slice(0, 5).map(f => f.marks)).toEqual([['X'], ['3', '/'], ['12'], ['5', '12'], ['-', '4']]);
        expect(score.total).toBe(46);
        expect(nineProgress(Array(10).fill(12)).done).toBe(true);
        expect(scoreNineGame(Array(10).fill(12)).total).toBe(120);
        expect(nineProgress([3])).toMatchObject({ frame: 0, roll: 1, remaining: 6 });
    });

    it('9本をひし形に置き、次のフレームは9本に立て直す', () => {
        expect(NINE_LAYOUT.length).toBe(9);
        const game = new Game([{ name: 'a' }], { seed: 3, mode: 'ninepin' });
        expect(game.standing).toBe(ALL_NINE);
        while (game.progressOf(0).frame === 0) game.applyCommand(0, { type: 'throw', x: 0.2, angle: -0.008, power: 0.6, hook: 0 });
        expect(game.standing).toBe(ALL_NINE);
        expect(game.events[0].kind).toBe('nine');
    });

    it('10本の遊び方の倒れ方は変わらない', () => {
        const input = { standing: ALL_STANDING, params: { x: 0.2, angle: -0.008, power: 0.6, hook: 0 }, noise: 7 };
        expect(simulateThrow(input)).toEqual(simulateThrow({ ...input, kind: 'ten' }));
    });

    it('CPU どうしが最後まで進み、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(cpus, { seed: 11, mode: 'ninepin' });
            for (let i = 0; i < 60 && !game.isOver(); i++) expect(runCpuStep(game, PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).rolls).toEqual(game.rolls);
        }
    });
});
