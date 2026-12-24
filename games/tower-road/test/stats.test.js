import { describe, it, expect } from 'vitest';
import { bestText, normalizeStats, recordGame } from '../public/js/stats.js';

describe('最高記録', () => {
    it('面と難しさごとに、守った波と残り体力の最高を残す', () => {
        const stats = normalizeStats({ 'wind:normal': { played: -1, wave: 'x' } });
        expect(bestText(stats, 'wind', 'normal')).toBe('まだ記録がありません');
        expect(recordGame(stats, { map: 'wind', level: 'normal', phase: 'lost', wave: 4, lives: 0 }).best).toBe(true);
        expect(bestText(stats, 'wind', 'normal')).toBe('最高：4 波まで守った');
        expect(recordGame(stats, { map: 'wind', level: 'normal', phase: 'won', wave: 10, lives: 7 }).best).toBe(true);
        expect(recordGame(stats, { map: 'wind', level: 'normal', phase: 'won', wave: 10, lives: 3 }).best).toBe(false);
        expect(bestText(stats, 'wind', 'normal')).toBe('最高：クリア（残り体力 7）');
        expect(bestText(stats, 'wind', 'hard')).toBe('まだ記録がありません');
    });
});
