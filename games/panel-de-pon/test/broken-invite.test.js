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
for (const [name, value] of Object.entries({ window, document, navigator: blank(), location: new URL('http://localhost/?room=abc'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), getComputedStyle: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: (callback) => { next = callback; }, cancelAnimationFrame: () => {}, addEventListener: window.addEventListener })) {
    vi.stubGlobal(name, value);
}

const title = {};
vi.mock('../public/js/title.js', () => ({ showTitle: (actions) => Object.assign(title, actions), hideTitle() {} }));

await import('../public/js/main.js');

describe('読めない招待URL', () => {
    it('部屋に入れなかったことを、タイトルで知らせる', async () => {
        expect(title.notice).toBe('招待URLの部屋番号が読めなかったので、部屋に入れませんでした');
        const actual = await vi.importActual('../public/js/title.js');
        let made;
        document.createElement = () => (made = blank());
        actual.showTitle({ notice: title.notice });
        expect(made.innerHTML).toContain(title.notice);
    });
});
