import { describe, expect, it, vi } from 'vitest';

// ui.js を読み込むのに要る分だけの、画面の代わり
vi.stubGlobal('window', globalThis);
vi.stubGlobal('addEventListener', () => {});
vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('document', { querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {}, getElementById: () => null, documentElement: { style: { setProperty() {} }, classList: { add() {}, toggle() {} }, dataset: {} }, body: null });
const { default: UI } = await import('../public/js/ui.js');

// 飛び越えの途中（10 → 24）の画面
const midChain = () => Object.assign(Object.create(UI.prototype), {
    selected: 10,
    path: [10, 24],
    view: { over: false, myTurn: true, board: [], moves: [{ from: 10, path: [10, 24, 38] }] },
    controller: { undo: vi.fn(() => true), send: vi.fn() },
    render: vi.fn()
});

describe('飛び越えの途中の取りやめ', () => {
    it('始めの点を押すと、選びかけを解く', () => {
        const ui = midChain();
        ui.onCell(10);
        expect([ui.selected, ui.path]).toEqual([-1, []]);
        expect(ui.controller.send).not.toHaveBeenCalled();
    });

    it('待ったは、まず選びかけを解き、前の手は戻さない', () => {
        const ui = midChain();
        ui.undo();
        expect([ui.selected, ui.path]).toEqual([-1, []]);
        expect(ui.controller.undo).not.toHaveBeenCalled();
    });
});
