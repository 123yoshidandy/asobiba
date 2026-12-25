import { describe, it, expect } from 'vitest';

// 画面のコードを読むための、最小の代わり
const made = new Map();
const el = () => ({
    hidden: false, textContent: '', innerHTML: '', style: {}, open: false, addEventListener() {}, setAttribute() {}, showModal() {}, close() {}, focus() {},
    querySelector: () => null, querySelectorAll: () => [], classList: { add() {}, remove() {}, toggle() {} }
});
const byId = (id) => made.get(id) ?? made.set(id, el()).get(id);
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: byId, querySelector: byId, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');

describe('「飛ばす」の1回目', () => {
    it('次の面や次の回に持ち越さない', () => {
        const ui = Object.assign(Object.create(UI.prototype), { skipTimer: setTimeout(() => {}, 2000) });
        byId('skip').textContent = 'もう一度';
        ui.entered();
        expect(ui.skipTimer).toBe(0);
        expect(byId('skip').textContent).toBe('飛ばす');
    });
});
