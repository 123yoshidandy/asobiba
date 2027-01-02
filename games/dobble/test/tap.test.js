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

// pointerdown で受けるので、detail は 0 のまま
const press = (x, symbol = 3) => (handlers['table:pointerdown'] ?? []).forEach(fn => fn({
    detail: 0, clientX: x, clientY: 100, preventDefault: () => {},
    target: { closest: () => ({ dataset: { symbol: String(symbol) } }) }
}));

describe('マークの二度押し', () => {
    it('取ったあと、同じ場所の2回目ははずれにしない。別の場所は通す', () => {
        const send = vi.fn(() => true);
        app.controller = { send, isReplay: false, now: () => 0 };
        app.view = { phase: 'play', viewer: 0, players: [{ top: 0, lockUntil: 0 }], center: 1 };
        app.swappedAt = -Infinity;
        const again = (x) => { app.pendingClaim = false; press(x); };
        again(100);
        again(104);
        expect(send).toHaveBeenCalledTimes(1);
        again(220);
        expect(send).toHaveBeenCalledTimes(2);
    });
});
