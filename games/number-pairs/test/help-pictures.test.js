import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES, SCENES, sceneHtml, okOf } from '../public/js/help-pictures.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    it('場面は、遊び方の [data-pic] と1つずつ対応する', () => {
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it('○✕はルールの判定どおり', () => {
        expect(SCENES.match.map(okOf)).toEqual([true, true, false]);
        expect(SCENES.place.map(okOf)).toEqual([true, false, true]);
        expect(SCENES.wrap.map(okOf)).toEqual([true]);
        for (const name of SCENE_NAMES) expect(sceneHtml(name)).not.toMatch(/undefined|NaN/);
    });
});
