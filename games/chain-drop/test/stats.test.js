import { describe, it, expect } from 'vitest';
import { bestText, emptyStats, normalizeStats, recordGame } from '../public/js/stats.js';

const match = (mode, score, winner = null) => ({ mode, cpu: mode === 'cpu' ? 'normal' : null, winner, players: [{ score, maxChain: 2 }] });

describe('記録', () => {
    it('1 人は最高得点、CPU 戦は勝ち数', () => {
        const stats = emptyStats();
        expect(recordGame(stats, match('solo', 100)).best).toBe(true);
        expect(recordGame(stats, match('solo', 50)).best).toBe(false);
        recordGame(stats, match('cpu', 10, 0));
        recordGame(stats, match('cpu', 10, 1));
        expect(stats.solo).toEqual({ played: 2, bestScore: 100, bestChain: 2 });
        expect(stats.cpu.normal).toEqual({ played: 2, wins: 1, bestChain: 2 });
        expect(bestText(stats, 'cpu', 'normal')).toContain('2 戦 1 勝');
    });

    it('壊れた保存でも投げない', () => {
        expect(normalizeStats('x')).toEqual(emptyStats());
    });
});
