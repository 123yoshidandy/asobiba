// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

describe('サイコロが転がる間', () => {
    it('「次へ」などを受け付けず、時間がたてば受け付ける（二度押しで出目を飛ばさない）', () => {
        const send = vi.fn();
        const ui = Object.assign(Object.create(UI.prototype), { view: { phase: 'farkle', turn: 0, you: 0 }, controller: { send }, rollingUntil: 0 });
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        ui.lockWhileRolling();
        ui.press('next');
        expect(send).not.toHaveBeenCalled();
        now.mockReturnValue(5000);
        ui.press('next');
        expect(send).toHaveBeenCalledWith({ type: 'next' });
        vi.restoreAllMocks();
    });
});
