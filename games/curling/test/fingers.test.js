// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

const make = (phase) => Object.assign(Object.create(UI.prototype), {
    phase, aim: 0, power: 0.5, drag: null, sweepHeld: false, canvas: {}, layout: { unit: (dx, dy) => [dx / 100, -dy / 100] }, renderControls() {}
});

describe('2本目の指', () => {
    it('狙いを引いている間は、2本目の指で狙いが飛ばない', () => {
        const ui = make('aim');
        ui.onPointerDown({ pointerId: 1, clientX: 100, clientY: 100 });
        ui.onPointerDown({ pointerId: 2, clientX: 300, clientY: 300 });
        ui.onPointerMove({ pointerId: 2, clientX: 400, clientY: 400 });
        expect([ui.aim, ui.power]).toEqual([0, 0.5]);
        ui.onPointerUp({ pointerId: 2 });
        expect(ui.drag?.id).toBe(1);
    });

    it('掃いている間に2本目の指を離しても、掃きつづける', () => {
        const ui = make('flight');
        ui.onPointerDown({ pointerId: 1 });
        ui.onPointerDown({ pointerId: 2 });
        ui.onPointerUp({ pointerId: 2 });
        expect(ui.sweepHeld).toBe(true);
        ui.onPointerUp({ pointerId: 1 });
        expect(ui.sweepHeld).toBe(false);
    });
});
