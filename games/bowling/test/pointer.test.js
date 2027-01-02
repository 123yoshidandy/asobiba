// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

describe('2本目の指', () => {
    let on;
    let ui;
    let now;

    beforeEach(() => {
        on = { throw: {}, lane: {} };
        const element = (store) => ({ addEventListener: (type, f) => { if (store) store[type] = f; }, classList: { add() {}, remove() {} }, style: {}, setAttribute() {}, setPointerCapture() {} });
        const found = { throw: element(on.throw) };
        document.getElementById = id => (found[id] ??= element());
        ui = Object.create(UI.prototype);
        Object.defineProperty(ui, 'canThrow', { value: true });
        Object.defineProperty(ui, 'busy', { value: false });
        Object.assign(ui, { canvas: element(on.lane), holding: null, lastPower: 0.5, aimState: {}, invalidate() {}, syncSliders() {}, setGauge() {}, toast: vi.fn(), throwBall: vi.fn() });
        ui.bindControls();
        now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    });
    afterEach(() => now.mockRestore());

    const send = (target, type, pointerId, x = 0, y = 0) => on[target][type]({ pointerId, clientX: x, clientY: y, preventDefault() {} });

    it('「投げる」を押している間の2本目の指は、投げも押し直しもしない', () => {
        send('throw', 'pointerdown', 1);
        now.mockReturnValue(1800);
        send('throw', 'pointerdown', 2);
        send('throw', 'pointerup', 2);
        expect(ui.throwBall).not.toHaveBeenCalled();
        send('throw', 'pointerup', 1);
        expect(ui.throwBall).toHaveBeenCalledTimes(1);
    });

    it('レーンをはじいている間の2本目の指は、はじきを奪わない', () => {
        send('lane', 'pointerdown', 1, 100, 500);
        send('lane', 'pointerdown', 2, 100, 100);
        now.mockReturnValue(1200);
        send('lane', 'pointerup', 2, 100, 100);
        expect(ui.throwBall).not.toHaveBeenCalled();
        send('lane', 'pointerup', 1, 100, 300);
        expect(ui.throwBall).toHaveBeenCalledTimes(1);
    });
});
