import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES, drawScene, sceneHtml, sceneSize } from '../public/js/help-pictures.js';
import { MULT_MAX, POINTS } from '../public/js/table.js';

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

    it.each(SCENE_NAMES)('%s：図は 300×230 に収まり、台と同じ描画で描ける（未定義の値が混ざらない）', (name) => {
        const { width, height } = sceneSize(name);
        expect(width).toBeLessThanOrEqual(300);
        expect(height).toBeLessThanOrEqual(230);
        const out = sceneHtml(name);
        expect(out).toContain('aria-hidden="true"');
        expect(out).not.toMatch(/undefined|NaN/);
        const { ctx, calls } = fakeContext();
        expect(() => drawScene(name, ctx)).not.toThrow();
        expect(calls).toContain('arc'); // 台と同じ描画（バンパー・ボールの丸）が呼ばれている
    });

    it('点・倍率の数字は、ルールの定数から出している', () => {
        expect(sceneHtml('bumper')).toContain(`+${POINTS.bumper}`);
        expect(sceneHtml('sling')).toContain(`+${POINTS.sling}`);
        expect(sceneHtml('targets')).toContain(`+${POINTS.targetsAll.toLocaleString('en-US')}`);
        expect(sceneHtml('lanes')).toContain(`×${MULT_MAX}`);
    });
});
