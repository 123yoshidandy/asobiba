// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

describe('窓を開いている間の自動', () => {
    const original = document.querySelector;
    afterEach(() => {
        document.querySelector = original;
        vi.useRealTimers();
    });

    const setup = (isOnline) => {
        vi.useFakeTimers();
        const state = { open: false, plays: 0 };
        document.querySelector = () => (state.open ? {} : null);
        const ui = Object.assign(Object.create(UI.prototype), {
            controller: { isOnline }, view: { mode: 'basic', rounds: 0, pot: { up: [] } }, settings: { pace: 'normal' },
            autoTimer: null, autoKey: null, canPlay: () => true, play: () => state.plays++
        });
        return { ui, state };
    };

    it('開いている間は進まず、閉じたら続き、続けて開け閉めしても1回だけ進む', () => {
        const { ui, state } = setup(false);
        ui.scheduleAuto();
        state.open = true;
        vi.advanceTimersByTime(10000);
        expect(state.plays).toBe(0);
        state.open = false;
        ui.scheduleAuto(); // 閉じたとき
        state.open = true;
        state.open = false;
        ui.scheduleAuto(); // すぐに開け閉めしても、予約は増えない
        vi.advanceTimersByTime(10000);
        expect(state.plays).toBe(1);
    });

    it('オンラインは止めない', () => {
        const { ui, state } = setup(true);
        state.open = true;
        ui.scheduleAuto();
        vi.advanceTimersByTime(10000);
        expect(state.plays).toBe(1);
    });
});
