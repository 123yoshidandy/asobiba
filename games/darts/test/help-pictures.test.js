import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES, sceneHtml } from '../public/js/help-pictures.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    it('場面は 4〜8 つで、遊び方の [data-pic] と1つずつ対応する', () => {
        expect(SCENE_NAMES.length).toBeGreaterThanOrEqual(4);
        expect(SCENE_NAMES.length).toBeLessThanOrEqual(8);
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it.each(SCENE_NAMES)('%s：図は、ゲームの判定から計算した点数を持ち、未定義の値が混ざらない', (name) => {
        const out = sceneHtml(name);
        expect(out).toContain('pic');
        expect(out).not.toMatch(/undefined|NaN/);
    });

    it('点数の説明は、ボードの判定と同じ（トリプル20 は 60 点、ダブル16 は 32 点）', () => {
        const board = sceneHtml('board');
        expect(board).toContain('トリプル20</b>：60点');
        expect(board).toContain('ダブル16</b>：32点');
        expect(board).toContain('インナーブル</b>：50点');
        expect(sceneHtml('bust')).toContain('T20');
    });
});
