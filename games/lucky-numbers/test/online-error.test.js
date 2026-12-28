// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

// 描き直すと自動の操作を予約する画面の代わり
function screen(ready) {
    const sent = vi.fn();
    const view = { logs: ['a'] };
    const ui = Object.assign(Object.create(UI.prototype), {
        controller: { net: { isReady: () => ready }, getView: () => view }, toast: vi.fn(),
        renderGame() { clearTimeout(this.autoDrawTimer); this.autoDrawTimer = setTimeout(sent, 500); }
    });
    const refuse = () => {
        ui.onOnlineError('混み合っています');
        vi.runAllTimers();
    };
    return { ui, view, sent, refuse };
}

describe('オンラインで操作が断られたとき', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('つながっていない間は、自動の操作を予約し直さない', () => {
        const { sent, refuse } = screen(false);
        refuse();
        expect(sent).not.toHaveBeenCalled();
    });

    it('つながっているときは、3回まで予約し直す', () => {
        const { sent, refuse } = screen(true);
        for (let i = 0; i < 5; i++) refuse();
        expect(sent).toHaveBeenCalledTimes(3);
    });

    it('対局が進んだら、数え直す', () => {
        const { view, sent, refuse } = screen(true);
        for (let i = 0; i < 4; i++) refuse();
        view.logs.push('b');
        refuse();
        expect(sent).toHaveBeenCalledTimes(4);
    });
});
