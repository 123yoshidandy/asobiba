import { describe, it, expect } from 'vitest';
import { chooseCpuCommand, normalizeLevel, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { solo, versus } from './helpers.js';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('?')).toBe('normal');
    });

    it('探す側は、潜水艦の場所が違っても同じ手を選ぶ（のぞかない）', () => {
        const game = versus(5);
        game.applyCommand(1, { type: 'place', cell: 0 });
        const before = chooseCpuCommand(game, 0, PROFILES.strong);
        game.sub = 48;
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual(before);
    });

    it.each(['easy', 'normal', 'strong'])('1人用を %s が最後まで解く', (difficulty) => {
        const game = solo(3, { difficulty });
        for (let i = 0; i < 200 && !game.isOver(); i++) runCpuStep(game, 0, PROFILES.strong);
        expect(game.isOver()).toBe(true);
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ seeds: 40, a: 'strong', b: 'normal' });
        const normal = runMatches({ seeds: 20, a: 'normal', b: 'easy' });
        expect(strong.stuck + normal.stuck).toBe(0);
        expect(strong.wins).toBeGreaterThan(strong.losses);
        expect(normal.wins).toBeGreaterThan(normal.losses);
    });
});
