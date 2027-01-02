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
const emit = (type) => (handlers[type] ?? []).forEach(handler => handler({}));
const window = blank();
window.addEventListener = (type, handler) => { (handlers[type] ??= []).push(handler); };
const document = blank();
document.hidden = false;
document.querySelector = (selector) => (String(selector).includes('[open]') ? null : blank());
document.querySelectorAll = () => [];
document.getElementById = () => blank();
for (const [name, value] of Object.entries({ window, document, navigator: blank(), location: new URL('http://localhost/'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, addEventListener: window.addEventListener })) {
    vi.stubGlobal(name, value);
}

const { default: UI } = await import('../public/js/ui.js');
const app = Object.create(UI.prototype);
app.bindStatic();

describe('画面を離れたとき', () => {
    it('CPU のいない対局は、窓が見えたまま操作がほかに移っても（blur）時計を止め、戻ると（focus）再開する', () => {
        const controller = { isOnline: false, isReplay: false, paused: false, pause: vi.fn(), resume: vi.fn(), game: { isOver: () => false, players: [{ isCPU: false }] } };
        app.controller = controller;
        emit('blur');
        expect(controller.pause).toHaveBeenCalled();
        emit('focus');
        expect(controller.resume).toHaveBeenCalled();
    });
});
