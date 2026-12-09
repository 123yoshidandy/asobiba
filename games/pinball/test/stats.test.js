import { describe, it, expect } from 'vitest';
import { emptyStats, formatScore, formatTime, normalizeStats, recordGame } from '../public/js/stats.js';

describe('記録', () => {
    it('はじめは空', () => {
        expect(emptyStats()).toEqual({ played: 0, best: 0, total: 0, last: 0 });
    });

    it('1ゲームごとに、回数・合計・直前の点が増え、ハイスコアは高いときだけ更新する', () => {
        const stats = emptyStats();
        expect(recordGame(stats, 1200)).toEqual({ best: true });
        expect(recordGame(stats, 800)).toEqual({ best: false });
        expect(recordGame(stats, 5000)).toEqual({ best: true });
        expect(stats).toEqual({ played: 3, best: 5000, total: 7000, last: 5000 });
    });

    it('0 点のゲームは、ハイスコアを更新しない（回数は数える）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, 0)).toEqual({ best: false });
        expect(stats.played).toBe(1);
    });

    it('壊れた保存でも、決まった形に直す（投げない）', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats('x')).toEqual(emptyStats());
        expect(normalizeStats({ played: -3, best: 'a', total: 12.7, last: NaN })).toEqual({ played: 0, best: 0, total: 12, last: 0 });
        expect(normalizeStats({ played: 2, best: 900, total: 1500, last: 600 })).toEqual({ played: 2, best: 900, total: 1500, last: 600 });
    });

    it('表示：点は3桁区切り、時間は分:秒', () => {
        expect(formatScore(1234567)).toBe('1,234,567');
        expect(formatTime(125)).toBe('2:05');
        expect(formatTime(-5)).toBe('0:00');
    });
});
