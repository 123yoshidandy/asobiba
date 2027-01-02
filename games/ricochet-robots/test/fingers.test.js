import { describe, it, expect, vi } from 'vitest';

// 画面のコードを読むための、何を読んでも呼んでも同じものを返す空の部品。盤の受け口だけは覚える
const blank = () => new Proxy(function () {}, {
    get: (target, key) => {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        if (key === 'then') return undefined;
        if (key === 'open') return false;
        if (!(key in target) || key === 'length' || key === 'name') target[key] = blank();
        return target[key];
    },
    set: (target, key, value) => { Object.defineProperty(target, key, { value, writable: true, configurable: true }); return true; },
    apply: () => blank(),
    construct: () => blank()
});

const handlers = {};
const board = blank();
board.addEventListener = (type, handler) => { handlers[type] = handler; };
board.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 160 });
const window = blank();
const document = blank();
document.hidden = false;
document.querySelector = (selector) => (selector === '#board' ? board : String(selector).includes('[open]') ? null : blank());
document.querySelectorAll = () => [];
document.getElementById = () => blank();
for (const [name, value] of Object.entries({ window, document, navigator: blank(), location: new URL('http://localhost/'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, addEventListener: () => {} })) {
    vi.stubGlobal(name, value);
}

await import('../public/js/main.js');
const app = globalThis.window.__app;

describe('2本目の指', () => {
    it('ロボットを引いている間は、2本目の指で始点が変わらない', () => {
        app.controller = { isOnline: false, isReplay: false, send: vi.fn(), now: () => 0 };
        app.view = { mode: 'solo', phase: 'play', round: { phase: 'solve', revealAt: 0 }, robots: [0, 17], viewer: 0, board: { walls: [], targets: [] } };
        const send = (type, pointerId, clientX, clientY) => handlers[type]({ type, pointerId, isPrimary: pointerId === 1, clientX, clientY, target: { closest: () => null }, preventDefault() {} });
        board.viewBox = { baseVal: { x: 0, y: 0, width: 160, height: 160 } };
        app.selected = 0;
        send('pointerdown', 1, 5, 5);
        send('pointerdown', 2, 150, 80);
        send('pointerup', 1, 5, 5);
        send('pointerup', 2, 150, 80);
        expect(app.controller.send).not.toHaveBeenCalled();
    });
});
