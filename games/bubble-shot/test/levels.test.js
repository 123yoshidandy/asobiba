import { describe, expect, it } from 'vitest';
import { createGame, DEAD_Y, floating, lowestY } from '../public/js/game.js';
import { LEVEL_COUNT, VARIANTS } from '../public/js/levels.js';
import { solve } from '../scripts/solver.mjs';

const LEVELS = Array.from({ length: LEVEL_COUNT }, (_, i) => i + 1);

describe('面', () => {
    it('すべての面に、確かめた配りの番号がある', () => {
        expect(VARIANTS).toHaveLength(LEVEL_COUNT);
    });

    it.each(LEVELS)('面 %i は、浮いた玉がなく、線より上から始まる', (level) => {
        const game = createGame({ level });
        expect(floating(game)).toEqual([]);
        expect(lowestY(game)).toBeLessThan(DEAD_Y - 60);
    });

    it.each(LEVELS)('面 %i は、消し切れる', (level) => {
        expect(solve(createGame({ level })).won).toBe(true);
    });
});
