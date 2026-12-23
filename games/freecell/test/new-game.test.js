// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

const make = raw => {
    const calls = [];
    const ui = Object.assign(Object.create(UI.prototype), {
        els: { newGame: {} }, session: { mode: 'free' }, freeSave: () => raw, startFree: () => calls.push('start')
    });
    return { ui, calls };
};

describe('メニューの「新しいゲーム」', () => {
    it('負けになる途中の対戦があるときは、もう一度押すと始める', () => {
        const { ui, calls } = make({ commands: [{}] });
        ui.requestNewGame();
        expect(calls).toEqual([]);
        expect(ui.els.newGame.textContent).toBe('もう一度押すと負けになります');
        ui.requestNewGame();
        expect(calls).toEqual(['start']);
    });

    it('動かしていなければ、1回で始める', () => {
        const { ui, calls } = make({ commands: [] });
        ui.requestNewGame();
        expect(calls).toEqual(['start']);
    });
});
