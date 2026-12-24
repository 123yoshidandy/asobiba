// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

const make = (value, unfinished) => {
    const start = vi.fn();
    const ui = Object.assign(Object.create(UI.prototype), {
        armed: null, els: { number: { value }, start: { innerHTML: 'ゲーム開始', set textContent(text) { this.innerHTML = text; } } },
        hasUnfinished: () => unfinished, startFree: start, setNumberError() {}, toast: vi.fn()
    });
    return { ui, start };
};

describe('タイトルの「ゲーム開始」', () => {
    it('途中の対局があれば2回押しで始め、1回目は番号を消さない', () => {
        const { ui, start } = make('123', true);
        ui.startFromTitle({ detail: 1 });
        expect(start).not.toHaveBeenCalled();
        expect(ui.els.number.value).toBe('123');
        expect(ui.els.start.innerHTML).toBe('やめて新しく？');
        ui.startFromTitle({ detail: 0 });
        expect(start).toHaveBeenCalledWith(123);
        expect(ui.els.number.value).toBe('');
    });

    it('番号の誤りは、確かめより先に知らせる', () => {
        const { ui, start } = make('0', true);
        ui.startFromTitle({ detail: 1 });
        expect(ui.toast).toHaveBeenCalled();
        expect(ui.els.start.innerHTML).toBe('ゲーム開始');
        expect(start).not.toHaveBeenCalled();
    });

    it('途中の対局がなければ、1回で始める', () => {
        const { ui, start } = make('', false);
        ui.startFromTitle({ detail: 1 });
        expect(start).toHaveBeenCalledWith(null);
    });
});
