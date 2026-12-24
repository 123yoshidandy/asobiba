import { describe, it, expect } from 'vitest';
import { bestText, emptyStats, formatClock, formatScore, normalizeStats, recordGame, recordStage, unlockedStages } from '../public/js/stats.js';

const result = (over) => ({ difficulty: 'normal', startStage: 1, reached: 0, score: 0, won: false, ...over });

describe('記録', () => {
    it('はじめは空', () => {
        expect(emptyStats().played).toBe(0);
        expect(bestText(emptyStats(), 'normal')).toBe('まだ遊んでいません');
        expect(unlockedStages(emptyStats(), 'easy')).toBe(1);
    });

    it('ステージをクリアした時点では、到達したステージだけを残す（回数と得点は数えない）', () => {
        const stats = emptyStats();
        expect(recordStage(stats, 'normal', 1)).toBe(true);
        expect(recordStage(stats, 'normal', 1)).toBe(false);
        expect(stats.normal).toEqual({ played: 0, won: 0, bestScore: 0, bestStage: 1 });
        expect(stats.played).toBe(0);
        expect(unlockedStages(stats, 'normal')).toBe(2);
        expect(bestText(stats, 'normal')).toBe('ステージ 1 まで');
        expect(unlockedStages(normalizeStats(JSON.parse(JSON.stringify(stats))), 'normal')).toBe(2);
    });

    it('高い得点のときだけ最高を更新する（難しさごとに別）。クリアしたステージは多いほうが残る', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result({ score: 1200, reached: 1 }))).toEqual({ best: true });
        expect(recordGame(stats, result({ score: 800, reached: 2 }))).toEqual({ best: false });
        expect(recordGame(stats, result({ difficulty: 'hard', score: 500, reached: 1 }))).toEqual({ best: true });
        expect(stats.normal).toEqual({ played: 2, won: 0, bestScore: 1200, bestStage: 2 });
        expect(stats.hard).toEqual({ played: 1, won: 0, bestScore: 500, bestStage: 1 });
        expect(stats.played).toBe(3);
        expect(bestText(stats, 'normal')).toBe('最高 1,200 点・ステージ 2 まで');
    });

    it('途中のステージから始めた遊びは、最高得点にしない（ステージの到達だけ残す）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result({ startStage: 2, score: 9999, reached: 2 }))).toEqual({ best: false });
        expect(stats.normal.bestScore).toBe(0);
        expect(stats.normal.bestStage).toBe(2);
        expect(unlockedStages(stats, 'normal')).toBe(3);
    });

    it('ぜんぶクリアは回数を数え、次に始められるステージは最大 3', () => {
        const stats = emptyStats();
        recordGame(stats, result({ score: 30000, reached: 3, won: true }));
        expect(stats.normal.won).toBe(1);
        expect(unlockedStages(stats, 'normal')).toBe(3);
        expect(bestText(stats, 'normal')).toBe('最高 30,000 点・ぜんぶクリア 1 回');
    });

    it('得点 0 のゲームは、最高を更新しない（回数は数える）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result())).toEqual({ best: false });
        expect(stats.normal.played).toBe(1);
        expect(bestText(stats, 'normal')).toBe('ステージ 0 まで');
    });

    it('壊れた保存でも、決まった形に直す（投げない）', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats('x')).toEqual(emptyStats());
        expect(normalizeStats({ played: -3, normal: { bestScore: 'a', played: 2.9, bestStage: 99 }, hard: 5 }).normal).toEqual({ played: 2, won: 0, bestScore: 0, bestStage: 3 });
        expect(normalizeStats({ easy: { bestScore: 4000, won: 2, played: 3, bestStage: 8 } }).easy).toEqual({ played: 3, won: 2, bestScore: 4000, bestStage: 3 });
    });

    it('表示：点は 3 桁区切り、時間は分:秒', () => {
        expect(formatScore(1234567)).toBe('1,234,567');
        expect(formatClock(7200)).toBe('2:00');
        expect(formatClock(3659)).toBe('1:00');
        expect(formatClock(-5)).toBe('0:00');
    });
});
