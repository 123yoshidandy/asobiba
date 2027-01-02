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

describe('話し合いの時計', () => {
    it('ホームへ戻って続きから始めても、もう一度動き出す', () => {
        const interval = vi.spyOn(globalThis, 'setInterval').mockReturnValue(1);
        const ui = Object.assign(Object.create(UI.prototype), { settings: { talk: '3' }, talkRound: 0, controller: null });
        ui.startTalk({ phase: 'vote', round: 1 });
        ui.stopGame();
        ui.startTalk({ phase: 'vote', round: 1 });
        expect(interval).toHaveBeenCalledTimes(2);
        interval.mockRestore();
    });
});
