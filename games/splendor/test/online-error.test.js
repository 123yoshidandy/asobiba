// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

const screen = (ready) => Object.assign(Object.create(UI.prototype), {
    view: { logCount: 5 }, controller: { net: { isReady: () => ready } }, toast: vi.fn(), render: vi.fn()
});
const refuse = (ui) => {
    ui.onOnlineError('混み合っています');
    vi.runAllTimers();
};

describe('オンラインで自動のパスが断られたとき', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('つながっていない間は、予約し直さない', () => {
        const ui = screen(false);
        refuse(ui);
        expect(ui.toast).toHaveBeenCalledTimes(1);
        expect(ui.render).not.toHaveBeenCalled();
    });

    it('つながっているときは、3回まで予約し直す', () => {
        const ui = screen(true);
        for (let i = 0; i < 5; i++) refuse(ui);
        expect(ui.render).toHaveBeenCalledTimes(3);
    });

    it('対局が進んだら、数え直す', () => {
        const ui = screen(true);
        for (let i = 0; i < 4; i++) refuse(ui);
        ui.view = { logCount: 6 };
        refuse(ui);
        expect(ui.render).toHaveBeenCalledTimes(4);
    });
});
