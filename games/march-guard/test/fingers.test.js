import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {}, stopBgm() {} } }));

const node = () => {
    const on = {};
    return { on, addEventListener: (type, f) => { on[type] = f; }, setPointerCapture() {}, classList: { toggle() {} } };
};

describe('撃つボタンを2本の指で押す', () => {
    it('2本目を離しても、押したままの指があれば撃ちつづける', () => {
        const nodes = { field: node(), fire: node() };
        globalThis.document = { getElementById: (id) => nodes[id] };
        const ui = Object.assign(Object.create(UI.prototype), { stick: null, drag: null, firing: null, playing: () => true, send() {} });
        ui.bindControls();
        const press = (type, pointerId) => nodes.fire.on[type]({ pointerId, button: 0, preventDefault() {} });
        press('pointerdown', 1);
        press('pointerdown', 2);
        press('pointerup', 2);
        expect(ui.firing).not.toBeNull();
        press('pointerup', 1);
        expect(ui.firing).toBeNull();
    });
});
