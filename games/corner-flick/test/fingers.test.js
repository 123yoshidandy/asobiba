// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('2本目の指', () => {
    it('引いている間に2本目の指を離しても、弾かない', () => {
        const ui = Object.create(UI.prototype);
        Object.defineProperty(ui, 'myTurn', { value: true });
        Object.defineProperty(ui, 'placed', { value: 0 });
        const controller = { send: vi.fn() };
        Object.assign(ui, { layout: {}, canvas: { setPointerCapture() {} }, controller, drag: null, pull: null, draw() {},
            pointOf: (e) => ({ x: e.x, y: e.y }), pullOf: () => ({ aim: 0, power: 0.5 }) });
        ui.onPointerDown({ pointerId: 1, x: 0, y: 0 });
        ui.onPointerDown({ pointerId: 2, x: 50, y: 50 });
        ui.onPointerUp({ pointerId: 2, x: 50, y: 50 });
        expect(controller.send).not.toHaveBeenCalled();
        ui.onPointerUp({ pointerId: 1, x: 0, y: 40 });
        expect(controller.send).toHaveBeenCalledTimes(1);
    });
});
