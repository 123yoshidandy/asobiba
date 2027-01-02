import { describe, it, expect, vi } from 'vitest';

const applied = [];
vi.mock('../public/js/game.js', async (original) => ({ ...await original(), applyCommand: (game, command) => { applied.push(command); return true; } }));
vi.mock('../public/js/music.js', () => ({ music: { play() {} }, playSong() {} }));

const found = new Map();
const node = () => {
    const on = {};
    return { on, addEventListener: (type, f) => { on[type] = f; }, setPointerCapture() {}, setAttribute() {}, append() {}, querySelectorAll: () => [], dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: {}, getBoundingClientRect: () => ({ left: 0, width: 100 }) };
};
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
globalThis.document = { addEventListener() {}, getElementById: (id) => found.get(id) ?? found.set(id, node()).get(id), createElement: node, querySelector: () => null, querySelectorAll: () => [] };
const { default: UI } = await import('../public/js/ui.js');

describe('指が取り上げられたとき', () => {
    it('プランジャーは、撃たずに戻す', () => {
        const ui = Object.assign(Object.create(UI.prototype), { game: { phase: 'ready' }, paused: false, pointers: new Map([[1, 'plunger']]) });
        ui.bind();
        found.get('field').on.pointercancel({ type: 'pointercancel', pointerId: 1 });
        expect(applied).toEqual([{ type: 'plunger', cancel: true }]);
    });
});
