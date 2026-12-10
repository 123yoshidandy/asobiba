import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES, sceneHtml } from '../public/js/help-pictures.js';
import { compileHole, simulateShot } from '../public/js/physics.js';
import { MAX_STROKES } from '../public/js/game.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    it('場面は 4〜8 つで、遊び方の [data-pic] と1つずつ対応する', () => {
        expect(SCENE_NAMES.length).toBeGreaterThanOrEqual(4);
        expect(SCENE_NAMES.length).toBeLessThanOrEqual(8);
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it.each(SCENE_NAMES)('%s：図の SVG は 300px に収まり、未定義の値が混ざらず、読み上げでは飛ばす', (name) => {
        const out = sceneHtml(name);
        expect(out).not.toMatch(/undefined|NaN/);
        expect(out).toContain('class="pic"');
        for (const [, width] of out.matchAll(/<svg class="course-svg"[^>]*? width="([\d.]+)"/g)) expect(Number(width)).toBeLessThanOrEqual(260);
        // 図の SVG はすべて装飾（意味は説明の文字で伝える）
        const svgs = [...out.matchAll(/<svg [^>]*>/g)].map(m => m[0]);
        svgs.forEach(tag => expect(tag).toContain('aria-hidden="true"'));
    });

    it('壁で回り込む図の打ち方は、本当にカップに入る（物理で確かめる）', () => {
        const bank = { par: 3, tee: [16, 38], cup: [74, 38], outline: 'M4 6 H96 V44 H4 Z', islands: ['M42 20 H56 V44 H42 Z'], route: [[16, 38], [74, 38]] };
        const r = simulateShot(compileHole(bank), { x: 16, y: 38 }, { angle: -0.688, power: 0.83 });
        expect(r.result).toBe('cup');
    });

    it('打ち切りの打数は、ルールの定数から出している', () => {
        expect(sceneHtml('score')).toContain(`${MAX_STROKES}打`);
    });
});
