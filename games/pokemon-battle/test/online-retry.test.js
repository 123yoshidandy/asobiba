import { describe, it, expect, vi } from 'vitest';

// 画面のモジュールは読み込むときに音の切り替えボタンを探すので、最小の代役を置いてから読む
vi.stubGlobal('document', { addEventListener() {}, querySelectorAll: () => [], getElementById: () => null });
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('MutationObserver', class { observe() {} });
const { default: UI } = await import('../public/js/ui.js');

const screen = (ready) => ({ controller: { net: { net: { isReady: () => ready } } }, scheduleAuto: vi.fn() });
const refuse = (ui, times) => { for (let i = 0; i < times; i++) UI.prototype.retryAuto.call(ui); };

describe('オンラインで自動の操作が断られたとき', () => {
    it('つながっていない間は、予約し直さない', () => {
        const ui = screen(false);
        refuse(ui, 3);
        expect(ui.scheduleAuto).not.toHaveBeenCalled();
    });

    it('つながっているときは、3回まで予約し直す', () => {
        const ui = screen(true);
        refuse(ui, 5);
        expect(ui.scheduleAuto).toHaveBeenCalledTimes(3);
    });

    it('対局が進んだら、数え直す', () => {
        const ui = screen(true);
        refuse(ui, 4);
        ui.autoFails = 0; // 新しいビューで進んでいたら、update がこう戻す
        refuse(ui, 1);
        expect(ui.scheduleAuto).toHaveBeenCalledTimes(4);
    });
});
