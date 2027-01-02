import { describe, it, expect, vi } from 'vitest';

const on = {};
const record = (type, f) => { on[type] = f; };
const viewport = { addEventListener: record, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
globalThis.window = { addEventListener: record, matchMedia: () => ({ matches: false }) };
globalThis.document = { addEventListener() {}, getElementById: () => null, querySelector: (s) => (s === '#board' ? viewport : null), querySelectorAll: () => [] };
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
const { default: UI } = await import('../public/js/ui.js');

describe('指が取り上げられたとき', () => {
    it('盤を押したことにしない', () => {
        const ui = Object.assign(Object.create(UI.prototype), { camera: { tx: 0, ty: 0, scale: 1 }, tapBoard: vi.fn() });
        try { ui.bindBoard(); } catch { /* 拡大のボタンなどは調べない */ }
        const e = { pointerId: 1, clientX: 5, clientY: 5 };
        on.pointerdown(e);
        on.pointercancel({ ...e, type: 'pointercancel' });
        expect(ui.tapBoard).not.toHaveBeenCalled();
        on.pointerdown(e);
        on.pointerup({ ...e, type: 'pointerup' });
        expect(ui.tapBoard).toHaveBeenCalledTimes(1);
    });
});
