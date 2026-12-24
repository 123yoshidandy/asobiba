import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES, drawScene, sceneHtml, sceneSize, timingState, flicks } from '../public/js/help-pictures.js';
import { arrivalOf } from '../public/js/game.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

// canvas の代わり：呼ばれた描画の命令を覚えるだけの文脈
function fakeContext() {
    const calls = [];
    const target = {};
    return {
        calls,
        ctx: new Proxy(target, {
            get: (_, name) => (name in target ? target[name] : (...args) => {
                calls.push([String(name), args]);
                return String(name).startsWith('create') ? { addColorStop() {} } : undefined;
            }),
            set: (_, name, value) => { target[name] = value; return true; }
        })
    };
}

describe('遊び方の図', () => {
    it('場面は、遊び方の [data-pic] と1つずつ対応する', () => {
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it.each(SCENE_NAMES)('%s：幅 300 までに収まり、読み上げの文を持って描ける', (name) => {
        const { w, h } = sceneSize(name);
        expect(w).toBeLessThanOrEqual(300);
        expect(h).toBeLessThanOrEqual(260);
        const out = sceneHtml(name);
        expect(out).toMatch(/role="img" aria-label="[^"]+"/);
        expect(out).not.toMatch(/undefined|NaN/);
        const { ctx, calls } = fakeContext();
        expect(() => drawScene(name, ctx)).not.toThrow();
        expect(calls.length).toBeGreaterThan(5);
        expect(calls.some(([, args]) => args.some(a => Number.isNaN(a)))).toBe(false);
    });

    it('打ちどきの図は球が手元にあり、上は前回転・下は下回転', () => {
        const { flight } = timingState();
        expect(flight.fault).toBeNull();
        expect(flight.t).toBe(arrivalOf(flight));
        expect(flicks().up.cut).toBe(false);
        expect(flicks().down.cut).toBe(true);
    });
});
