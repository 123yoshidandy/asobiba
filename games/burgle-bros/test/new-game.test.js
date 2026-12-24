import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

// 音は読み込むときに画面を使うので、差し替える
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));

// 画面の部品の代わり（クラスと中身だけを持つ）
function fakeDocument() {
    const elements = new Map();
    const create = () => {
        const classes = new Set();
        return {
            hidden: false,
            innerHTML: '',
            textContent: '',
            classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) }
        };
    };
    return { getElementById: (id) => elements.get(id) ?? elements.set(id, create()).get(id) };
}

describe('次の対局を始めるとき', () => {
    it('前の対局の画面を描き直さず、残った知らせを消す', () => {
        vi.stubGlobal('document', fakeDocument());
        const ui = Object.create(UI.prototype);
        const drawn = [];
        ui.view = { logTotal: 99 };
        ui.controller = { stop() {} };
        ui.render = () => drawn.push(ui.view);
        ui.update = () => {};
        document.getElementById('roll').classList.add('show');
        document.getElementById('news').classList.add('show');

        ui.beginGame({ stop() {} });

        expect(drawn).toEqual([]);
        expect(ui.view).toBe(null);
        expect(document.getElementById('news').classList.contains('show')).toBe(false);
        expect(document.getElementById('roll').classList.contains('show')).toBe(false);
        vi.unstubAllGlobals();
    });
});
