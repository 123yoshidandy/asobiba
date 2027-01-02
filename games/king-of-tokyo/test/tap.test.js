import { describe, it, expect, vi } from 'vitest';

// 画面のコードを読むための、何を読んでも呼んでも同じものを返す空の部品。id ごとに覚えて、押したときの受け口を呼べるようにする
const blank = () => new Proxy(function () {}, {
    get: (target, key) => {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        if (key === 'then') return undefined;
        if (key === 'open' || key === 'hidden') return false;
        if (key === 'length') return 0;
        if (key === 'name') return '';
        if (!(key in target)) target[key] = blank();
        return target[key];
    },
    set: (target, key, value) => { Object.defineProperty(target, key, { value, writable: true, configurable: true }); return true; },
    apply: () => blank(),
    construct: () => blank()
});
const handlers = {};
const elements = {};
const element = (id) => (elements[id] ??= Object.assign(blank(), { addEventListener: (type, fn) => { (handlers[`${id}:${type}`] ??= []).push(fn); } }));
const click = (id, event) => (handlers[`${id}:click`] ?? []).forEach(fn => fn(event));
const document = blank();
document.querySelector = (selector) => (String(selector).includes('[open]') ? null : element(String(selector).replace(/^#/, '')));
document.querySelectorAll = () => [];
document.getElementById = element;
for (const [name, value] of Object.entries({ window: blank(), document, navigator: blank(), location: new URL('http://localhost/'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, addEventListener: () => {} })) {
    vi.stubGlobal(name, value);
}
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

await import('../public/js/main.js');
const app = globalThis.window.__app;

const press = (detail) => click('actions', { detail, target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'reroll' } } : null) } });

describe('振り直しの二度押し', () => {
    it('素早い二度押しの2回目では、振り直さない', () => {
        vi.useFakeTimers();
        click('start', { detail: 1 });
        const send = vi.spyOn(app.controller, 'send').mockImplementation(() => {});
        press(1);
        press(2);
        expect(send).toHaveBeenCalledTimes(1);
        press(0); // キーボードは通す
        expect(send).toHaveBeenCalledTimes(2);
        vi.useRealTimers();
    });
});
