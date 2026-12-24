// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

const make = () => Object.assign(Object.create(UI.prototype), {
    armed: null, queue: [], timer: null, spinning: false,
    view: { you: 0, phase: 'bet', round: 2, legal: { bet: true } },
    display: { phase: 'bet', round: 2 }
});

describe('やめる・終わりにする', () => {
    it('2回押し。続けざまの2回目は無視し、キーボードは通す', () => {
        const ui = make();
        const button = { innerHTML: 'やめる', set textContent(value) { this.innerHTML = value; } };
        const run = vi.fn();
        ui.confirmTwice(button, { detail: 1 }, '終わりにする？', run);
        ui.confirmTwice(button, { detail: 1 }, '終わりにする？', run);
        expect(run).not.toHaveBeenCalled();
        expect(button.innerHTML).toBe('終わりにする？');
        ui.confirmTwice(button, { detail: 0 }, '終わりにする？', run);
        expect(run).toHaveBeenCalledTimes(1);
        expect(button.innerHTML).toBe('やめる');
    });
});

describe('ほかの席の賭けの再生中', () => {
    it('賭けは置ける。玉を回す・次の回が控えていれば止める', () => {
        const ui = make();
        ui.timer = 1;
        ui.queue = [{ type: 'bet', seat: 1 }];
        expect(ui.canBet()).toBe(true);
        for (const type of ['spin', 'round', 'timeup']) {
            ui.queue = [{ type }];
            expect(ui.canBet()).toBe(false);
        }
        ui.queue = [];
        ui.spinning = true;
        expect(ui.canBet()).toBe(false);
    });
});
