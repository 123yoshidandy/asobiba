// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('タイトルへ戻る', () => {
    it('結果の窓を開く待ちを取り消す', () => {
        const ui = Object.create(UI.prototype);
        const cancelResult = vi.fn();
        Object.assign(ui, { controller: null, cancelResult, renderTitle: () => {} });
        ui.showTitle();
        expect(cancelResult).toHaveBeenCalled();
    });
});
