import { describe, it, expect, vi } from 'vitest';

const listeners = {};
globalThis.window = { addEventListener: (type, f) => { listeners[type] = f; }, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
globalThis.document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
const { default: UI } = await import('../public/js/ui.js');

describe('2本目の指', () => {
    it('タイルを引いている間に2本目の指を離しても、引っぱりは終わらない', () => {
        const ui = Object.assign(Object.create(UI.prototype), { active: () => true, drag: null, onPointerUp: vi.fn() });
        const tile = { dataset: { tile: 'a' } };
        ui.onPointerDown({ pointerId: 1, isPrimary: true, pointerType: 'touch', target: { closest: () => tile }, clientX: 0, clientY: 0 });
        listeners.pointerup({ type: 'pointerup', pointerId: 2 });
        expect(ui.onPointerUp).not.toHaveBeenCalled();
        listeners.pointerup({ type: 'pointerup', pointerId: 1 });
        expect(ui.onPointerUp).toHaveBeenCalledTimes(1);
    });
});
