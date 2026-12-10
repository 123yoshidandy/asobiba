import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { HELP_NUMBERS, SCENE_NAMES, drawScene, sceneHtml, sceneSize } from '../public/js/help-pictures.js';
import { COMBO_MAX, COMBO_STEP, ITEMS, STAGES } from '../public/js/game.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

// canvas の代わり：呼ばれた描画の命令を数えるだけの文脈
function fakeContext() {
    const calls = [];
    const target = {};
    return {
        calls,
        ctx: new Proxy(target, {
            get: (_, name) => (name in target ? target[name] : (...args) => {
                calls.push(String(name));
                if (String(name).startsWith('create')) return { addColorStop() {} };
                return undefined;
            }),
            set: (_, name, value) => { target[name] = value; return true; }
        })
    };
}

describe('遊び方の図', () => {
    it('場面は 4〜8 つで、遊び方の [data-pic] と 1 つずつ対応する', () => {
        expect(SCENE_NAMES.length).toBeGreaterThanOrEqual(4);
        expect(SCENE_NAMES.length).toBeLessThanOrEqual(8);
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it.each(SCENE_NAMES)('%s：図は 300×260 に収まり、盤と同じ描画で描ける（未定義の値が混ざらない）', (name) => {
        const { w, h } = sceneSize(name);
        expect(w).toBeLessThanOrEqual(300);
        expect(h).toBeLessThanOrEqual(260);
        const out = sceneHtml(name);
        expect(out).toContain('aria-hidden="true"');
        expect(out).not.toMatch(/undefined|NaN/);
        const { ctx, calls } = fakeContext();
        expect(() => drawScene(name, ctx)).not.toThrow();
        expect(calls.some(name => name === 'fill' || name === 'fillRect')).toBe(true);
    });

    it('数字は、ルールの定数から出している', () => {
        expect(sceneHtml('combo')).toContain(`<b>${COMBO_STEP} 個</b>`);
        expect(sceneHtml('combo')).toContain(`×${COMBO_MAX}`);
        expect(sceneHtml('stages')).toContain(`<b>${STAGES} 面</b>`);
        expect(Object.keys(ITEMS)).toHaveLength(4);
    });

    it('遊び方の文の [data-num] は、すべて定数の表にある', () => {
        const names = [...html.matchAll(/data-num="(\w+)"/g)].map(match => match[1]);
        expect(names.length).toBeGreaterThan(0);
        for (const name of names) expect(HELP_NUMBERS[name]).toBeDefined();
    });

    it('遊び方は節（h3）に分かれ、タブにできる（8 つ以下）', () => {
        const sections = [...html.matchAll(/<h3[^>]*>/g)];
        expect(sections.length).toBeGreaterThanOrEqual(4);
        expect(sections.length).toBeLessThanOrEqual(8);
    });
});
