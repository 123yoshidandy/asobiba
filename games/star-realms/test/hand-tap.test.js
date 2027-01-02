import { describe, it, expect, vi } from 'vitest';

// 画面の代わりの空の部品。id ごとの要素は覚えて、窓の開け閉めと window の知らせを試せるようにする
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
const elements = {};
const element = (id) => (elements[id] ??= (() => {
    const el = { open: false, hidden: false };
    el.showModal = () => { el.open = true; };
    el.close = () => { el.open = false; };
    const rest = blank();
    return new Proxy(el, { get: (t, k) => (k in t ? t[k] : rest[k]), set: (t, k, v) => { t[k] = v; return true; } });
})());
const handlers = {};
const window = blank();
window.addEventListener = (type, fn) => { (handlers[type] ??= []).push(fn); };
const fire = (type) => (handlers[type] ?? []).forEach((fn) => fn({}));
const document = blank();
document.hidden = false;
document.querySelector = (s) => (String(s).includes('[open]') ? Object.values(elements).find((e) => e.open) ?? null : element(String(s).replace(/^#/, '')));
document.querySelectorAll = () => [];
document.getElementById = element;
for (const [name, value] of Object.entries({ window, document, navigator: blank(), location: new URL('http://localhost/'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, addEventListener: () => {} })) {
    vi.stubGlobal(name, value);
}
const { default: UI } = await import('../public/js/ui.js');

describe('手札の二度押し', () => {
    it('同じ所の素早い2回目は隣の札を出さない。別の場所とキーボードは通す', () => {
        const send = vi.fn();
        const ui = Object.assign(Object.create(UI.prototype), { view: {}, armedBuy: null, findCard: (_, id) => ({ id: Number(id) }), canAct: () => true, send });
        ui.tapCard('hand', '1', 1, { x: 100, y: 500 });
        ui.tapCard('hand', '2', 2, { x: 104, y: 501 });
        expect(send).toHaveBeenCalledTimes(1);
        ui.tapCard('hand', '2', 1, { x: 180, y: 500 });
        ui.tapCard('hand', '3', 0, { x: 180, y: 500 });
        expect(send).toHaveBeenCalledTimes(3);
    });
});
