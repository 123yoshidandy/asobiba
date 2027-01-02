import { describe, it, expect, vi } from 'vitest';

// 画面のコードを読むための、何を読んでも呼んでも同じものを返す空の部品。window の受け口だけは覚える
const blank = () => new Proxy(function () {}, {
    get: (target, key) => {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        if (key === 'then') return undefined;
        if (key === 'open') return false; // 窓はどれも閉じている
        if (!(key in target) || key === 'length' || key === 'name') target[key] = blank();
        return target[key];
    },
    set: (target, key, value) => { Object.defineProperty(target, key, { value, writable: true, configurable: true }); return true; },
    apply: () => blank(),
    construct: () => blank()
});

const handlers = {};
let next = null;
const emit = (type) => (handlers[type] ?? []).forEach(handler => handler({}));
const window = blank();
window.addEventListener = (type, handler) => { (handlers[type] ??= []).push(handler); };
const document = blank();
document.hidden = false;
document.querySelector = (selector) => (String(selector).includes('[open]') ? null : blank());
document.querySelectorAll = () => [];
document.getElementById = () => blank();
for (const [name, value] of Object.entries({ window, document, navigator: blank(), location: new URL('http://localhost/'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), getComputedStyle: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: (callback) => { next = callback; }, cancelAnimationFrame: () => {}, addEventListener: window.addEventListener })) {
    vi.stubGlobal(name, value);
}

const title = {};
vi.mock('../public/js/title.js', () => ({ showTitle: (actions) => Object.assign(title, actions), hideTitle() {} }));

await import('../public/js/main.js');
const app = globalThis.window.__app;
const { DEFAULT_SETTINGS } = await import('../public/js/settings.js');

let now = performance.now();
const advance = (frames) => { for (let i = 0; i < frames; i++) next(now += 1000 / 60); };

describe('画面を離れたとき', () => {
    it('CPU 対戦は、窓が見えたまま操作がほかに移っても（blur）止まり、戻ると（focus）数えてから再開する', () => {
        title.onSolo({ ...DEFAULT_SETTINGS, sound: 'off', bgm: 'off' });
        now = performance.now();
        advance(400);
        const counter = () => app.game.counter;
        const started = counter();
        expect(started).toBeGreaterThan(0);
        emit('blur');
        advance(120);
        expect(counter()).toBe(started);
        emit('focus');
        advance(30);
        expect(counter()).toBe(started); // 数えの間
        advance(300);
        expect(counter()).toBeGreaterThan(started);
    });
});
