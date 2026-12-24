import { describe, it, expect } from 'vitest';
import { normalizeLevel, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, snapshot } from './helpers.js';

describe('CPU', () => {
    it('古い強さの名前や知らない名前を読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it.each(['easy', 'normal', 'strong'])('%s どうしで、最後まで進む', (level) => {
        for (const [seed, count] of [[1, 2], [2, 6]]) {
            expect(playMatch({ profiles: Array(count).fill(level), seed }).game.isOver()).toBe(true);
        }
    });

    it('同じ局面なら、同じ手を打つ', () => {
        const a = makeGame(4);
        const b = makeGame(4);
        for (let i = 0; i < 30; i++) {
            runCpuStep(a, a.turn, PROFILES.easy);
            runCpuStep(b, b.turn, PROFILES.easy);
        }
        expect(snapshot(a)).toBe(snapshot(b));
    });

    it('つよい > ふつう > やさしい', () => {
        expect(runMatches({ games: 60, profiles: ['strong', 'normal'] }).wins[0]).toBeGreaterThan(33);
        expect(runMatches({ games: 60, profiles: ['normal', 'easy'] }).wins[0]).toBeGreaterThan(48);
    }, 60000);
});
