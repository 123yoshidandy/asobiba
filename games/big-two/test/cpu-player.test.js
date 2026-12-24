import { describe, it, expect } from 'vitest';
import { runMatches } from '../scripts/cpu-match.mjs';
import { normalizeLevel } from '../public/js/cpu-player.js';

const average = (result, i) => result.penalty[i] / result.finished;

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it('つよいは、ふつうの中に1人で入ると失点が少ない', () => {
        const r = runMatches({ games: 200, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(r.stuck).toBe(0);
        expect(average(r, 0)).toBeLessThan((average(r, 1) + average(r, 2) + average(r, 3)) / 3);
    });

    it('ふつうは、やさしいより失点が少ない', () => {
        const r = runMatches({ games: 100, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(average(r, 0)).toBeLessThan(average(r, 1));
    });
});
