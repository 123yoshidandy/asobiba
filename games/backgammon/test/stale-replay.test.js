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

describe('前の対局の再生の残り', () => {
    it('対局を開き直したあとに終わっても、新しい画面は書き換えない', async () => {
        const ui = new UI();
        let finish;
        ui.animateStep = () => new Promise(resolve => { finish = resolve; });
        for (const name of ['draw', 'renderPanels', 'renderActions', 'playSound', 'sync']) ui[name] = vi.fn();
        ui.controller = {};
        ui.view = { seat: 0 };
        ui.shown = {};
        ui.queue = [{ type: 'play', seat: 1, before: {}, dice: [1, 2], moves: [{ from: 1, die: 1 }] }];
        const old = ui.playQueue();
        ui.controller = {};
        ui.rivalTurn = 'new';
        ui.animating = true;
        finish();
        await old;
        expect(ui.rivalTurn).toBe('new');
        expect(ui.animating).toBe(true);
    });
});
