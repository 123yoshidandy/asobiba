import { describe, it, expect } from 'vitest';
import { normalizeStats, recordGame, bestText } from '../public/js/stats.js';

const game = (phase, floor, turn) => ({ phase, floor, turn, player: { lv: 3 } });

describe('記録', () => {
    it('壊れた値は 0 にする', () => {
        expect(normalizeStats({ played: -1, bestFloor: 'x' })).toEqual(normalizeStats(null));
    });

    it('深さと、宝を取るまでの最短の手数を残す', () => {
        const stats = normalizeStats(null);
        expect(bestText(stats)).toBe('まだ記録がありません');
        expect(recordGame(stats, game('dead', 4, 200)).best).toBe(true);
        expect(recordGame(stats, game('dead', 3, 100)).best).toBe(false);
        expect(recordGame(stats, game('clear', 8, 900)).best).toBe(true);
        expect(recordGame(stats, game('clear', 8, 950)).best).toBe(false);
        expect(bestText(stats)).toBe('宝を 2 回・最短 900 手');
    });
});
