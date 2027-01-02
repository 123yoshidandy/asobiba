import { describe, it, expect, vi } from 'vitest';

// 画面のコードを読むための、最小の代わり
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
globalThis.document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
vi.mock('../public/js/music.js', () => ({ music: { play() {} }, playSong() {}, songForLevel: () => 'calm' }));
const { default: UI } = await import('../public/js/ui.js');

describe('同じボタンを2本の指で押す', () => {
    it('片方を離しても、残りの指の長押しは続く', () => {
        const released = [];
        const ui = Object.assign(Object.create(UI.prototype), {
            padPointers: new Map([[1, { act: 'left', player: 0 }], [2, { act: 'left', player: 0 }]]),
            padUp: (act) => released.push(act)
        });
        ui.onPadUp({ pointerId: 2, target: {} });
        expect(released).toEqual([]);
        ui.onPadUp({ pointerId: 1, target: {} });
        expect(released).toEqual(['left']);
    });
});
