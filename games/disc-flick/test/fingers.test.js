// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('2本目の指', () => {
    it('引いている間に2本目の指を離しても、打たない', () => {
        const shoot = vi.fn();
        const ui = Object.assign(Object.create(UI.prototype), { phase: 'aim', layout: {}, view: { seat: 0 }, pos: 0, drag: null, pull: null,
            canvas: { setPointerCapture() {} }, pointOf: (e) => ({ x: 0, y: e.y }), pullOf: () => ({ aim: 0, power: 0.5 }), shoot, renderControls() {}, refresh() {} });
        ui.onPointerDown({ pointerId: 1, y: 0 });
        ui.onPointerDown({ pointerId: 2, y: 0 });
        ui.onPointerUp({ pointerId: 2, y: 0 });
        expect(shoot).not.toHaveBeenCalled();
        ui.onPointerUp({ pointerId: 1, y: 100 });
        expect(shoot).toHaveBeenCalledTimes(1);
    });
});
