import { describe, it, expect } from 'vitest';
import { normalizeLevel, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';
import { makeGame } from './helpers.js';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it.each(['easy', 'normal', 'strong'])('%s どうしで最後まで進む', (level) => {
        expect(playMatch({ profiles: [level, level], seed: 7 }).game.isOver()).toBe(true);
    }, 60000);

    it('同じ局面では、同じ手を選ぶ', () => {
        const [a, b] = [makeGame(3), makeGame(3)];
        for (let i = 0; i < 15; i++) {
            runCpuStep(a, a.actors()[0], PROFILES.strong);
            runCpuStep(b, b.actors()[0], PROFILES.strong);
        }
        expect(a.commands).toEqual(b.commands);
    });

    it('ふつうも、ブロックを選ぶことがある', () => {
        const modes = [1, 2, 3, 4, 5, 6].flatMap(seed => playMatch({ profiles: ['normal', 'normal'], seed }).game.commands.map(c => c.command.mode));
        expect(modes).toContain('block');
        expect(modes).toContain('receive');
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 16, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 20, profiles: ['normal', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1]);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    }, 60000);
});
