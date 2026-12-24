import { describe, expect, it } from 'vitest';
import { chooseMove } from '../public/js/cpu-player.js';
import { applyCommand, createGame, MAX_X, settle } from '../public/js/game.js';

const duel = (a, b, seed) => {
    const game = createGame({ mode: 'two', seed });
    const first = seed % 2;
    while (!game.over && game.log.length < 30) {
        applyCommand(game, chooseMove(game, game.turn === first ? a : b));
        settle(game);
    }
    return game.over ? Number(game.over.loser !== first) : 0.5;
};

describe('CPU', () => {
    it.each(['easy', 'normal', 'strong'])('%s は、置ける手を返し、同じ局面では同じ手', (level) => {
        const game = createGame({ seed: 4 });
        const move = chooseMove(game, level);
        expect(Math.abs(move.x)).toBeLessThanOrEqual(MAX_X);
        expect(chooseMove(game, level)).toEqual(move);
        expect(game.log).toEqual([]);
        expect(applyCommand(game, move)).toBe(true);
    });

    it('つよいは、ふつうに勝ち越す', () => {
        const seeds = [1, 2, 3, 4, 5, 6];
        const wins = seeds.reduce((sum, seed) => sum + duel('strong', 'normal', seed), 0);
        expect(wins).toBeGreaterThan(seeds.length * 0.6);
    });
});
