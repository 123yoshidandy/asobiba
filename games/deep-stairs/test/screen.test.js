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

describe('跳ぶ先を選ぶ途中', () => {
    it('持ち物を開いたら、選びかけをやめる', () => {
        const ui = Object.assign(Object.create(UI.prototype), {
            aimSlot: 1, walk: null, render() {},
            state: { bag: [], log: [], player: { lv: 1, xp: 0, power: 0, weapon: null, shield: null } }
        });
        ui.openBag();
        expect(ui.aimSlot).toBe(-1);
    });
});
