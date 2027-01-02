import { describe, it, expect, vi } from 'vitest';

// 画面の代わりの、何を読んでも呼んでも同じものを返す空の部品。id ごとに覚えて、付けた受け口を呼べるようにする
const blank = () => new Proxy(function () {}, {
    get: (target, key) => {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        if (key === 'then') return undefined;
        if (key === 'length') return 0;
        if (key === 'name') return '';
        if ((key === 'open' || key === 'hidden') && !Object.hasOwn(target, key)) return false;
        if (!Object.hasOwn(target, key)) target[key] = blank();
        return target[key];
    },
    set: (target, key, value) => { Object.defineProperty(target, key, { value, writable: true, configurable: true }); return true; },
    apply: () => blank(),
    construct: () => blank()
});
const handlers = {};
const elements = {};
const element = (id) => (elements[id] ??= Object.assign(blank(), { addEventListener: (type, fn) => { (handlers[`${id}:${type}`] ??= []).push(fn); } }));
const click = (id, detail, dataset = {}) => (handlers[`${id}:click`] ?? []).forEach(fn => fn({ detail, target: { closest: () => ({ dataset, classList: blank() }) } }));
const document = blank();
document.querySelector = (selector) => (String(selector).includes('[open]') ? null : element(String(selector).replace(/^#/, '')));
document.querySelectorAll = () => [];
document.getElementById = element;
for (const [name, value] of Object.entries({ window: blank(), document, navigator: blank(), location: new URL('http://localhost/'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, addEventListener: () => {} })) {
    vi.stubGlobal(name, value);
}
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));
const { default: UI } = await import('../public/js/ui.js');

describe('受け渡しの二度押し', () => {
    it('渡す画面が出た直後の2回目の押しでは、見せない', () => {
        const ui = new UI();
        ui.settings = { ...ui.settings, mode: 'pair' };
        ui.newGame();
        const reveal = vi.spyOn(ui.controller, 'reveal').mockImplementation(() => {});
        expect(ui.controller.waitingFor()).not.toBeNull();
        click('reveal', 2);
        expect(reveal).not.toHaveBeenCalled();
        click('reveal', 0); // キーボードは通す
        expect(reveal).toHaveBeenCalledTimes(1);
    });
});
