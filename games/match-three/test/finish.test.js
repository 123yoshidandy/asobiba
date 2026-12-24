// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

afterEach(() => vi.useRealTimers());

describe('間をおいて出す結果', () => {
    const open = () => Object.assign(Object.create(UI.prototype), { token: 1, finish: vi.fn() });

    it('そのまま待てば、結果を出す', () => {
        vi.useFakeTimers();
        const ui = open();
        ui.finishSoon(600);
        vi.advanceTimersByTime(600);
        expect(ui.finish).toHaveBeenCalledTimes(1);
    });

    it('待つ間に別のゲームを始めたら、出さない', () => {
        vi.useFakeTimers();
        const ui = open();
        ui.finishSoon(600);
        ui.token++; // startGame・showTitle が進める
        vi.advanceTimersByTime(600);
        expect(ui.finish).not.toHaveBeenCalled();
    });
});
