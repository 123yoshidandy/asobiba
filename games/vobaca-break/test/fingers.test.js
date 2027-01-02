// 長押しでカードの説明を出している間に2本目の指が触れても、カードが入らないこと
import { describe, it, expect, vi } from 'vitest';
import { createDeckStore } from '../public/js/deck-store.js';
import { createDeckEditor } from '../public/js/deck-editor.js';

describe('指を区別する', () => {
    it('説明を出している間の2本目の指で、指を離してもデッキに足さない', () => {
        vi.useFakeTimers();
        const data = new Map();
        globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) };
        const part = () => ({ innerHTML: '', textContent: '', hidden: false, scrollTop: 0, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, focus() {}, querySelector: () => part(), querySelectorAll: () => [] });
        const on = {};
        const dialog = { ...part(), open: false, showModal() { this.open = true; }, addEventListener: (type, f) => { on[type] = f; } };
        globalThis.document = { createElement: () => dialog, body: { append() {} } };
        const store = createDeckStore();
        const deck = store.add({ name: 'あ' });
        createDeckEditor({ store }).open();
        const button = (act, extra = {}) => {
            const el = { dataset: { act, ...extra }, classList: { contains: () => false }, closest: () => el };
            el.closest = (selector) => (selector === '[data-id]' ? { dataset: { id: deck.id } } : selector.includes('add') && act !== 'add' ? null : el);
            return el;
        };
        on.click({ target: button('edit') });
        const tile = button('add', { code: '0' });
        on.pointerdown({ target: tile, isPrimary: true, clientX: 0, clientY: 0 });
        vi.advanceTimersByTime(1000);
        on.pointerdown({ target: { closest: () => null }, isPrimary: false, clientX: 50, clientY: 50 });
        on.pointerup({});
        on.click({ target: tile });
        expect(store.get(deck.id).cards).toEqual({});
        vi.useRealTimers();
    });
});
