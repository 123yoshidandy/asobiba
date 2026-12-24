import { describe, it, expect } from 'vitest';
import { createState, applyTo, destinations, legalCommands, commandError } from '../public/js/rules.js';

const marks = (map) => {
    const state = createState();
    Object.entries(map).forEach(([pt, v]) => { state.cells[pt] = v; });
    return state;
};

describe('おしならべの決まり', () => {
    it('押し込める端は、行と列の別の端（角は2つ、辺は3つ）', () => {
        expect(destinations(0).sort((a, b) => a - b)).toEqual([4, 20]);
        expect(destinations(2).sort((a, b) => a - b)).toEqual([0, 4, 22]);
        expect(legalCommands(createState())).toHaveLength(44);
    });

    it('抜いて押し込むと、間の駒がずれる', () => {
        const next = applyTo(marks({ 0: 0, 1: 1, 2: 2 }), { from: 0, to: 4 });
        expect(next.cells.slice(0, 5)).toEqual([1, 2, 0, 0, 1]);
    });

    it('相手の印と内側の駒は抜けず、同じ場所へは戻せない', () => {
        expect(commandError(marks({ 0: 2 }), { from: 0, to: 4 })).toBeTruthy();
        expect(commandError(createState(), { from: 6, to: 5 })).toBeTruthy();
        expect(commandError(createState(), { from: 0, to: 0 })).toBeTruthy();
    });

    it('5つ並べたら勝ち。相手の5つができる手は、自分もできていても相手の勝ち', () => {
        const win = applyTo(marks({ 0: 1, 1: 1, 2: 1, 3: 1 }), { from: 24, to: 4 });
        expect(win.winner).toBe(1);
        // 右の列を下へ押すと、上の行の ◯ がそろい、右上の ✕ が下がって2行目の ✕ もそろう
        const both = marks({ 0: 1, 1: 1, 2: 1, 3: 1, 4: 2, 5: 2, 6: 2, 7: 2, 8: 2 });
        const next = applyTo(both, { from: 24, to: 4 });
        expect(next.winner).toBe(2);
        expect(next.reason).toBe('gift');
    });
});
