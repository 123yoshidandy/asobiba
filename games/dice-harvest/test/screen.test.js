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

describe('再戦', () => {
    it('結果の窓を閉じた印を、次の対局に持ち越さない', () => {
        const controller = { isOnline: true };
        const ui = Object.assign(Object.create(UI.prototype), { controller, lookedAt: controller, onUpdate() {} });
        ui.beginGame(controller);
        expect(ui.lookedAt).toBe(null);
    });
});
