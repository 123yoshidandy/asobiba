// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import { SERVE_FRAMES } from '../public/js/table.js';

const make = (game, controller = {}) => Object.assign(Object.create(UI.prototype), {
    controller: { isOnline: false, mode: 'cpu', game, ...controller }, lastStallFrame: -1
});

describe('ホームの確かめ', () => {
    it('始まる前はすぐ戻り、始まっていれば止める', () => {
        for (const [game, asks] of [
            [{ phase: 'serve', frame: 1, scores: [0, 0] }, false],
            [{ phase: 'play', frame: SERVE_FRAMES + 1, scores: [0, 0] }, true],
            [{ phase: 'serve', frame: 1, scores: [1, 0] }, true],
            [{ phase: 'over', frame: 999, scores: [7, 0] }, false]
        ]) {
            const ui = make(game);
            ui.showTitle = vi.fn();
            ui.pauseForDialog = vi.fn();
            ui.goHome();
            expect(ui.pauseForDialog.mock.calls.length).toBe(asks ? 1 : 0);
            expect(ui.showTitle.mock.calls.length).toBe(asks ? 0 : 1);
        }
    });
});

describe('反則の知らせ', () => {
    it('相手のサーブを1回だけ知らせる', () => {
        const game = { events: [{ type: 'stall', seat: 0, frame: 700 }] };
        const ui = make(game);
        ui.toast = vi.fn();
        ui.handleStall(game);
        ui.handleStall(game);
        expect(ui.toast.mock.calls).toEqual([['10秒こえたので、CPU のサーブ']]);
    });
});
