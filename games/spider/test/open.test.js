import { describe, it, expect } from 'vitest';
import { normalizeStats, recordGame } from '../public/js/stats.js';
import adapter from '../public/js/race-adapter.js';

describe('札を全部見せる', () => {
    it('記録はふつうの対局と分け、読み直しても残る', () => {
        const stats = normalizeStats(null);
        recordGame(stats, 2, { won: true, moves: 90, ms: 1000, score: 400, open: true });
        expect(stats.free[2].played).toBe(0);
        expect(normalizeStats(JSON.parse(JSON.stringify(stats))).free.open2.won).toBe(1);
    });

    it('部屋の設定は、ないときは伏せる。配牌は変わらない', () => {
        expect(adapter.settings.validate({ suits: 1, minutes: 20 }).open).toBe(0);
        const plain = adapter.create({ seed: 5, settings: { suits: 1, minutes: 20 } });
        const open = adapter.create({ seed: 5, settings: { suits: 1, minutes: 20, open: 1 } });
        expect(plain.open).toBeUndefined();
        expect(open.open).toBe(true);
        expect(open.tableau).toEqual(plain.tableau);
        expect(adapter.replay({ seed: 5, settings: { suits: 1, minutes: 20, open: 1 }, log: ['d'] }).commands).toHaveLength(1);
    });
});
