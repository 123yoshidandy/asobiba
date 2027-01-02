import { describe, it, expect } from 'vitest';

// 画面のコードを読むための、最小の代わり
const el = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, style: { setProperty() {} }, querySelector: () => null, querySelectorAll: () => [] });
globalThis.MutationObserver = class { observe() {} };
globalThis.ResizeObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');

const nodes = () => {
    const found = new Map();
    document.getElementById = (id) => {
        if (!found.has(id)) {
            const on = {};
            found.set(id, { ...el(), on, dataset: {}, addEventListener: (type, f) => { on[type] = f; }, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100 }) });
        }
        return found.get(id);
    };
    return (id) => document.getElementById(id);
};

const at = (pointerId, clientX = 0) => ({ pointerId, clientX, clientY: 0, preventDefault() {} });

const build = () => {
    const node = nodes();
    const ui = Object.create(UI.prototype);
    Object.defineProperty(ui, 'canAct', { value: true });
    Object.assign(ui, { pointer: null, view: { placement: null }, renderer: {}, pointToTable: () => ({ x: 0, y: 0 }), cueSpot: () => ({ x: 0, y: 0 }), renderControls() {}, nudges: 0, powers: [] });
    ui.setPower = (v) => ui.powers.push(Math.round(v));
    ui.nudgeAim = () => { ui.nudges++; };
    ui.bind();
    return { ui, node };
};

describe('2本目の指', () => {
    it('狙っている間は、2本目の指が狙いを奪わない・終わらせない', () => {
        const { ui, node } = build();
        node('table').on.pointerdown(at(1));
        node('table').on.pointerdown(at(2));
        expect(ui.pointer.id).toBe(1);
        node('table').on.pointercancel(at(2));
        expect(ui.pointer?.id).toBe(1);
        node('table').on.pointerup(at(1));
        expect(ui.pointer).toBeNull();
    });

    it('強さのゲージは、始めた指だけで動く', () => {
        const { ui, node } = build();
        node('power').on.pointerdown(at(1, 50));
        node('power').on.pointerdown(at(2, 90));
        node('power').on.pointermove(at(2, 90));
        node('power').on.pointerup(at(2));
        node('power').on.pointermove(at(1, 20));
        expect(ui.powers).toHaveLength(2);
    });

    it('微調整を2本の指で押しても、離せば繰り返しが止まる', async () => {
        const { vi } = await import('vitest');
        vi.useFakeTimers();
        const { ui, node } = build();
        node('aim-left').on.pointerdown(at(1));
        vi.advanceTimersByTime(100);
        node('aim-left').on.pointerdown(at(2));
        vi.advanceTimersByTime(600);
        node('aim-left').on.pointerup(at(1));
        node('aim-left').on.pointerup(at(2));
        const stopped = ui.nudges;
        vi.advanceTimersByTime(600);
        expect(ui.nudges).toBe(stopped);
        vi.useRealTimers();
    });
});
