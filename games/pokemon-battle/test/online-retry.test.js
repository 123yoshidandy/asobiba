import { describe, it, expect, vi } from 'vitest';

// 画面のモジュールは読み込むときに音の切り替えボタンを探すので、最小の代役を置いてから読む
vi.stubGlobal('document', { addEventListener() {}, querySelectorAll: () => [], getElementById: () => null });
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('MutationObserver', class { observe() {} });
const { default: UI } = await import('../public/js/ui.js');

describe('オンラインで自動の操作が断られたとき', () => {
    it('次の操作を予約し直す。続けて断られたら、3回でやめる', () => {
        let scheduled = 0;
        const ui = { scheduleAuto: () => scheduled++ };
        for (let i = 0; i < 5; i++) UI.prototype.retryAuto.call(ui);
        expect(scheduled).toBe(3);
    });
});
