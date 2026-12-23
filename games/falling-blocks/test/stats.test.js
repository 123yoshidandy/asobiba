import { describe, it, expect } from 'vitest';
import { bestText, emptyStats, formatClock, formatFrames, formatScore, normalizeStats, recordGame, resultTitle } from '../public/js/stats.js';

const result = (over) => ({ mode: 'marathon', score: 0, lines: 0, level: 1, frames: 0, cleared: false, ...over });

describe('記録', () => {
    it('はじめは空', () => {
        expect(emptyStats().played).toBe(0);
        expect(bestText(emptyStats(), 'marathon')).toBe('まだ遊んでいません');
    });

    it('マラソン・2分アタックは、得点の高いときだけ最高を更新する（モードごとに別）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result({ score: 1200, lines: 8 }))).toEqual({ best: true });
        expect(recordGame(stats, result({ score: 800, lines: 12 }))).toEqual({ best: false });
        expect(recordGame(stats, result({ mode: 'ultra', score: 500, lines: 4 }))).toEqual({ best: true });
        expect(stats.marathon).toEqual({ played: 2, bestScore: 1200, bestLines: 12 });
        expect(stats.ultra).toEqual({ played: 1, bestScore: 500, bestLines: 4 });
        expect(stats.played).toBe(3);
    });

    it('40列ランは、40 列を消したときだけタイムを残す。短いほどよい', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result({ mode: 'sprint', frames: 6000, cleared: true }))).toEqual({ best: true });
        expect(recordGame(stats, result({ mode: 'sprint', frames: 7000, cleared: true }))).toEqual({ best: false });
        expect(recordGame(stats, result({ mode: 'sprint', frames: 5000, cleared: true }))).toEqual({ best: true });
        expect(recordGame(stats, result({ mode: 'sprint', frames: 100, cleared: false }))).toEqual({ best: false });
        expect(stats.sprint).toEqual({ played: 4, cleared: 3, bestFrames: 5000 });
        expect(bestText(stats, 'sprint')).toBe('最速 1:23.33');
    });

    it('得点 0 のゲームは、最高を更新しない（回数は数える）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result())).toEqual({ best: false });
        expect(stats.marathon.played).toBe(1);
    });

    it('壊れた保存でも、決まった形に直す（投げない）', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats('x')).toEqual(emptyStats());
        expect(normalizeStats({ played: -3, marathon: { bestScore: 'a', played: 2.9 }, sprint: 5 }).marathon).toEqual({ played: 2, bestScore: 0, bestLines: 0 });
        expect(normalizeStats({ sprint: { bestFrames: 4000, cleared: 2, played: 3 } }).sprint).toEqual({ played: 3, cleared: 2, bestFrames: 4000 });
    });

    it('表示：点は3桁区切り、タイムは分:秒.百分の一秒', () => {
        expect(formatScore(1234567)).toBe('1,234,567');
        expect(formatFrames(7502)).toBe('2:05.03');
        expect(formatFrames(-5)).toBe('0:00.00');
        expect(formatClock(7200)).toBe('2:00');
        expect(formatClock(3659)).toBe('1:00');
    });
});

describe('結果の見出し', () => {
    it('2分アタックで途中で詰んだら、最高でも「タイムアップ」と出さない', () => {
        expect(resultTitle(result({ mode: 'ultra', reason: 'blockout' }), false)).toBe('ゲームオーバー');
        expect(resultTitle(result({ mode: 'ultra', reason: 'lockout' }), true)).toBe('ゲームオーバー');
        expect(resultTitle(result({ mode: 'ultra', reason: 'time' }), false)).toBe('タイムアップ');
        expect(resultTitle(result({ mode: 'ultra', reason: 'time' }), true)).toBe('新記録！');
    });

    it('ほかのモード', () => {
        expect(resultTitle(result({}), false)).toBe('ゲームオーバー');
        expect(resultTitle(result({}), true)).toBe('新記録！');
        expect(resultTitle(result({ mode: 'sprint', cleared: true }), false)).toBe('クリア！');
        expect(resultTitle(result({ mode: 'sprint', cleared: true }), true)).toBe('最速の新記録！');
        expect(resultTitle(result({ mode: 'sprint' }), false)).toBe('40 列に届きませんでした');
    });
});
