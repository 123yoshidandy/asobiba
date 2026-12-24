import { describe, expect, it } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { patternMasks } from '../public/js/patterns.js';
import { scorePatternGame } from '../public/js/scoring.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

describe('1投勝負', () => {
    it('10回の並びはシードで決まり、同じ形は出ない', () => {
        expect(patternMasks(5)).toEqual(patternMasks(5));
        expect(new Set(patternMasks(5)).size).toBe(10);
    });

    it('全部倒すと 5 点の加点', () => {
        expect(scorePatternGame([1, 2], [1, 3]).total).toBe(1 + 5 + 2);
    });

    it('CPU どうしで10回ずつ投げて終わり、記録から再現できる', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 3, mode: 'pattern' });
        while (!game.isOver()) expect(runCpuStep(game, PROFILES.normal)).toBe(true);
        expect(game.commands.length).toBe(20);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).rolls).toEqual(game.rolls);
        expect(createGameView(game, 0)).not.toHaveProperty('seed');
    });

    it('遊び方のない古い記録は、ふつうのボウリング', () => {
        const game = new Game([{ name: 'a' }], { seed: 3 });
        expect(game.mode).toBe('standard');
        expect(game.persist().options).toEqual({ seed: 3 });
    });
});
