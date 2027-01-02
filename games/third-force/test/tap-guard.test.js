// 画面が切り替わった直後の二度押しが、次の画面の別のボタンや盤に当たらないこと
import { describe, it, expect, vi } from 'vitest';

// どの要素も、どの呼び出しも受けつける画面の代わり
const captures = vi.hoisted(() => []);
const nodes = vi.hoisted(() => new Map());
vi.hoisted(() => {
    const element = () => {
        const on = {};
        const own = {
            on, hidden: true, open: false, value: '', textContent: '', innerHTML: '', className: '', children: [], childNodes: [], dataset: {}, style: { setProperty() {} },
            classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
            addEventListener: (type, fn, capture) => { (on[capture ? `${type}!` : type] ??= []).push(fn); },
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }),
            getContext: () => new Proxy({}, { get: (t, k) => t[k] ?? (() => ({ addColorStop() {}, width: 0 })), set: (t, k, v) => { t[k] = v; return true; } }),
            querySelector: () => element(), querySelectorAll: () => [], closest: () => null
        };
        return new Proxy(own, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : () => element()) });
    };
    const $ = (id) => nodes.get(id) ?? nodes.set(id, element()).get(id);
    const data = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), key: () => null, length: 0 });
    vi.stubGlobal('document', Object.assign(element(), {
        getElementById: $, createElement: () => element(), body: element(), head: element(), documentElement: element(), hidden: false,
        addEventListener: (type, fn, capture) => { if (capture === true) captures.push([type, fn]); }
    }));
    vi.stubGlobal('window', Object.assign(element(), { matchMedia: () => ({ matches: false, addEventListener() {} }), devicePixelRatio: 1 }));
    vi.stubGlobal('location', { hash: '', search: '', origin: 'http://test', pathname: '/', hostname: 'test', href: 'http://test/' });
    vi.stubGlobal('history', { replaceState() {} });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
});
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
vi.mock('../public/js/pwa.mjs', () => ({ registerServiceWorker() {}, preventZoom() {} }));

const tap = (type, detail) => {
    const event = { type, detail, target: { closest: (s) => (s === '.screen' ? {} : null) }, stopPropagation: vi.fn(), preventDefault() {} };
    for (const [t, fn] of captures) if (t === type) fn(event);
    return event.stopPropagation.mock.calls.length > 0;
};

describe('二度押し', () => {
    it('対戦を始めた直後の指のタップは、次の画面に届かない', async () => {
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        await import('../public/js/main.js');
        nodes.get('watch').on.click[0]({ detail: 1 });
        now.mockReturnValue(1200);
        expect(tap('click', 1)).toBe(true);
        expect(tap('pointerdown', 0)).toBe(true);
        expect(tap('click', 0)).toBe(false); // キーボードは通す
        now.mockReturnValue(1600);
        expect(tap('click', 1)).toBe(false);
    });
});
