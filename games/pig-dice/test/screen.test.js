// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, afterEach, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('サイコロが転がる間', () => {
    afterEach(() => vi.restoreAllMocks());

    it('450ms以上は受け付けず、時間がたてば受け付ける', () => {
        const ui = Object.assign(Object.create(UI.prototype), { rollingUntil: 0 });
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        expect(ui.isRolling()).toBe(false);
        ui.lockWhileRolling();
        now.mockReturnValue(1450);
        expect(ui.isRolling()).toBe(true);
        now.mockReturnValue(2000);
        expect(ui.isRolling()).toBe(false);
    });
});
