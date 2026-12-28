import { expect, test, vi } from 'vitest';
import UI from '../public/js/ui.js';

// music.js は読み込んだ時点で画面に触れる
vi.mock('../public/js/music.js', () => ({ music: {} }));

test('画面の大きさが変わったら、手札の札の幅を測り直す', () => {
    const style = {};
    const hand = { children: [{}, {}], clientWidth: 204, clientHeight: 128, style: { setProperty: (name, value) => { style[name] = value; } } };
    globalThis.document = { querySelector: () => hand };
    try {
        UI.prototype.refit.call(UI.prototype);
        expect(style['--hw']).toBe('80px');
        hand.clientWidth = 104;
        UI.prototype.refit.call(UI.prototype);
        expect(style['--hw']).toBe('50px');
    } finally {
        delete globalThis.document;
    }
});
