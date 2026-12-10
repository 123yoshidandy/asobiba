import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { HELP_NUMBERS, SCENE_NAMES, drawScene, sceneHtml, sceneSize } from '../public/js/help-pictures.js';
import { FOOD_POINTS, GOLD_FRAMES, FPS } from '../public/js/game.js';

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
    it('場面は 4〜8 つで、遊び方の [data-pic] と1つずつ対応する', () => {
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
        expect(calls).toContain('fill');
    });

    it('エサの図の秒数は、ルールの定数から出している', () => {
        expect(sceneHtml('foods')).toContain(`<b>${GOLD_FRAMES / FPS}</b>`);
    });

    it('遊び方の文の [data-num] は、すべて定数の表にある。点・秒は定数と同じ', () => {
        const names = [...html.matchAll(/data-num="(\w+)"/g)].map(match => match[1]);
        expect(names.length).toBeGreaterThan(0);
        for (const name of names) expect(HELP_NUMBERS[name]).toBeDefined();
        expect(HELP_NUMBERS.apple).toBe(FOOD_POINTS.apple);
        expect(HELP_NUMBERS.gold).toBe(FOOD_POINTS.gold);
        expect(HELP_NUMBERS.goldSeconds).toBe(GOLD_FRAMES / FPS);
    });
});
