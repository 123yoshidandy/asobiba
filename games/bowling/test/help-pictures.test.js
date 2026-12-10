import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES } from '../public/js/help-pictures.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    it('場面は 4〜8 つで、遊び方の [data-pic] と1つずつ対応する', () => {
        expect(SCENE_NAMES.length).toBeGreaterThanOrEqual(4);
        expect(SCENE_NAMES.length).toBeLessThanOrEqual(8);
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it('図の中の得点の例は、スコアの計算と同じ（遊び方の文の数字と食い違わない）', async () => {
        const { scoreGame } = await import('../public/js/scoring.js');
        expect(scoreGame([10, 7, 2]).frames[0].score).toBe(19);
        expect(scoreGame([8, 2, 5]).frames[0].score).toBe(15);
        expect(scoreGame([10, 7, 3, 9, 0]).frames.slice(0, 3).map(f => f.total)).toEqual([20, 39, 48]);
        expect(scoreGame(Array(12).fill(10)).total).toBe(300);
        // 遊び方の文に書いた例と同じ数字が、図の説明にある
        expect(html).toContain('パーフェクト');
        expect(html).toContain('300点');
    });
});
