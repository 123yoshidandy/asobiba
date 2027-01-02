import { describe, it, expect, vi } from 'vitest';

// 画面のコードを読むための、最小の代わり
const help = { open: false };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
globalThis.document = { addEventListener() {}, getElementById: (id) => (id === 'help' ? help : null), querySelector: () => null, querySelectorAll: () => [] };
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
const { default: UI } = await import('../public/js/ui.js');

describe('盤を2本の指でなぞる', () => {
    it('狙いは始めた指だけで動き、2本目を離しても続く', () => {
        const on = {};
        const aimed = [];
        const ui = Object.create(UI.prototype);
        Object.defineProperty(ui, 'myTurn', { value: true });
        Object.assign(ui, { layout: {}, dragging: null, aimAt: (e) => aimed.push(e.pointerId), canvas: { addEventListener: (type, f) => { on[type] = f; }, setPointerCapture() {} } });
        ui.bindCanvas();
        const send = (type, pointerId) => on[type]({ pointerId, preventDefault() {} });
        send('pointerdown', 1);
        send('pointerdown', 2);
        send('pointermove', 2);
        send('pointerup', 2);
        send('pointermove', 1);
        expect(aimed).toEqual([1, 1]);
    });
});

describe('遊び方を開いている間に、弾の再生が終わる', () => {
    it('CPU を動かさない', () => {
        const controller = { resume: vi.fn() };
        const ui = Object.assign(Object.create(UI.prototype), { controller, refresh() {} });
        help.open = true;
        ui.settle();
        expect(controller.resume).not.toHaveBeenCalled();
        help.open = false;
        ui.settle();
        expect(controller.resume).toHaveBeenCalledTimes(1);
    });
});
