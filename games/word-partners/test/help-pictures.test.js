import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES, sceneHtml, colorCounts, turnSample } from '../public/js/help-pictures.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    it('場面は、遊び方の [data-pic] と1つずつ対応する', () => {
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it.each(SCENE_NAMES)('%s：読み上げの文か説明の行を持つ', (name) => {
        const out = sceneHtml(name);
        expect(out).toContain('pic-panel');
        expect(out).toContain('pic-cap');
        expect(out).not.toMatch(/undefined|NaN/);
    });

    it('枚数は配り方どおりで、手番の図は当たりと外れ', () => {
        expect(colorCounts()).toEqual({ G: 9, N: 13, K: 3 });
        const { game, good, none } = turnSample();
        expect(game.found[good]).toBe(true);
        expect(game.neutral[1][none]).toBe(true);
        expect(game.used).toBe(1);
    });
});
