import { describe, expect, it } from 'vitest';
import { emptyStats, normalizeStats, recordGame } from '../public/js/stats.js';

describe('札を全部見せる', () => {
    it('記録は、ふつうの対局と分ける', () => {
        const stats = emptyStats();
        recordGame(stats, 1, { won: true, moves: 90, ms: 1000, open: true });
        expect(stats.free[1].played).toBe(0);
        expect(stats.free.open1).toEqual({ played: 1, won: 1, bestMoves: 90, bestMs: 1000 });
        expect(normalizeStats(JSON.parse(JSON.stringify(stats)))).toEqual(stats);
    });
});
