import { describe, it, expect } from 'vitest';
import { chooseCpuCommand, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame } from './helpers.js';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('?')).toBe('normal');
    });

    it('ほかの人のねらいを入れ替えても、同じ手を選ぶ（のぞかない）', () => {
        const game = makeGame(11);
        const seat = game.turn;
        const before = chooseCpuCommand(game, seat, PROFILES.strong);
        game.players[1 - seat].goals = [...game.players[1 - seat].goals].reverse();
        expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ seeds: 10, a: 'strong', b: 'normal' });
        const normal = runMatches({ seeds: 10, a: 'normal', b: 'easy' });
        expect(strong.stuck + normal.stuck).toBe(0);
        expect(strong.wins).toBeGreaterThan(strong.losses);
        expect(normal.wins).toBeGreaterThan(normal.losses);
    });
});
