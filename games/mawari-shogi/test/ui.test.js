import { describe, it, expect, vi, beforeAll } from 'vitest';

const els = new Map();
const el = (id) => {
    if (!els.has(id)) els.set(id, { textContent: '', innerHTML: '', hidden: false, open: false, showModal() {} });
    return els.get(id);
};
let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('document', { getElementById: () => null, querySelector: el, querySelectorAll: () => [], addEventListener: () => {}, documentElement: { classList: { add() {}, toggle() {} } } });
    UI = (await import('../public/js/ui.js')).default;
});

const show = (you, winners) => {
    const ui = Object.create(UI.prototype);
    const players = [{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }];
    ui.view = { phase: 'end', you, winners, capped: true, players, results: [], goal: 128, ranks: ['歩'] };
    ui.controller = { isOnline: true };
    ui.showResult();
};

describe('結果の窓', () => {
    it('全員が同じなら引き分けと出す', () => {
        show(0, [0, 1]);
        expect(el('#result-title').textContent).toBe('引き分け');
    });

    it('観戦者には「もう一度」を出さない', () => {
        show(null, [0]);
        expect(el('#again').hidden).toBe(true);
    });
});
