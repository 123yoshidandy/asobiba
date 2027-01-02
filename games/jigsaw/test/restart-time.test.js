// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('最初からやり直す', () => {
    it('結果が付く前のやり直しは、時間を 0 に戻さない（最短記録が短く付かない）', () => {
        const ui = { session: { done: false, elapsed: 90000 }, game: { commands: [{}] }, cancelResult: null, closeDialogs: () => {}, stopTimer: () => {}, begin: vi.fn() };
        UI.prototype.restart.call(ui);
        expect(ui.begin.mock.calls[0][0].elapsed).toBe(90000);
    });
});
