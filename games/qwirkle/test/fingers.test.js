import { describe, it, expect, vi } from 'vitest';

const on = {};
const ghost = { style: {}, hidden: true };
globalThis.window = { addEventListener: (type, f) => { on[type] = f; }, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
globalThis.document = { addEventListener() {}, getElementById: () => ghost, querySelector: () => null, querySelectorAll: () => [] };
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
vi.mock('../public/js/motion/motion.js', async (original) => ({ ...await original(), rectOf: () => null }));
const { default: UI } = await import('../public/js/ui.js');

describe('指が取り上げられたとき', () => {
    it('引っぱっていたタイルは置かない', () => {
        const ui = Object.assign(Object.create(UI.prototype), { myTurn: () => true, trading: false, pending: [], selected: null,
            myHand: () => [null], cellAt: () => ({ x: 0, y: 0 }), placeAt: vi.fn(() => true), renderBoard() {}, render() {} });
        const slot = { dataset: { i: '0' }, classList: { add() {} } };
        ui.pointerDown({ pointerId: 1, clientX: 0, clientY: 0, target: { closest: () => slot } });
        try { on.pointermove({ pointerId: 1, clientX: 100, clientY: 100 }); } catch { /* 絵は調べない */ }
        on.pointercancel({ type: 'pointercancel', pointerId: 1, clientX: 100, clientY: 100 });
        expect(ui.placeAt).not.toHaveBeenCalled();
        expect(ui.selected).toBeNull();
    });
});
