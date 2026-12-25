import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, chooseCpuCommand, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';

const match = (a, b, games) => {
    let score = 0;
    for (let i = 0; i < games; i++) {
        const levels = i % 2 ? [b, a] : [a, b];
        const game = new Game(levels.map(cpuLevel => ({ name: cpuLevel, isCPU: true, cpuLevel })), { seed: 100 + i, wins: 1 });
        for (let step = 0; step < 5000 && !game.isOver(); step++) runCpuStep(game);
        if (game.winners.length === 1) score += levels[game.winners[0]] === a ? 1 : -1;
    }
    return score;
};

describe('CPU', () => {
    it('知らない強さは、ふつうになる', () => {
        expect(normalizeLevel('hard-x')).toBe('normal');
    });

    it('つよいはふつうに、ふつうはやさしいに勝ち越す', () => {
        expect(match('strong', 'normal', 12)).toBeGreaterThan(0);
        expect(match('normal', 'easy', 12)).toBeGreaterThan(0);
    });

    it('ほかの人が今選んだ向きで、手は変わらない', () => {
        const make = (dir) => {
            const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 9 });
            if (dir !== null) game.applyCommand(0, { type: 'move', dir });
            return chooseCpuCommand(game, 1, PROFILES.strong);
        };
        expect(make(0)).toEqual(make(null));
        expect(make(2)).toEqual(make(null));
    });
});
