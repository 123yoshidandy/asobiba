// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('オンラインで操作が断られたとき', () => {
    it('理由を出して描き直し、返事待ちの表示を戻す', () => {
        const ui = { controller: { getView: () => ({}) }, toast: vi.fn(), renderGame: vi.fn() };
        UI.prototype.onOnlineError.call(ui, '混み合っています');
        expect(ui.toast).toHaveBeenCalledWith('混み合っています');
        expect(ui.renderGame).toHaveBeenCalled();
    });
});
