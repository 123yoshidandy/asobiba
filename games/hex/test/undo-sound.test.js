// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, afterEach } from 'vitest';
import UI from '../public/js/ui.js';
import { music } from '../public/js/music.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const ended = () => ({ over: true, winner: 0, you: 0, events: [{ seq: 1, type: 'end' }] });
const playing = () => {
    const ui = Object.create(UI.prototype);
    Object.assign(ui, { lastSeq: 0, controller: {}, hotseat: () => false, recordLocalResult() {} });
    return ui;
};

describe('終わった直後の待った', () => {
    it('戻した盤の上で、勝ち負けの音を鳴らさない', () => {
        vi.useFakeTimers();
        const play = vi.spyOn(music, 'play').mockImplementation(() => {});
        const ui = playing();
        ui.view = ended();
        ui.playEvents(ui.view, { over: false });
        ui.view = { over: false };
        vi.advanceTimersByTime(1000);
        expect(play).not.toHaveBeenCalledWith('win');
    });

    it('戻さなければ鳴る', () => {
        vi.useFakeTimers();
        const play = vi.spyOn(music, 'play').mockImplementation(() => {});
        const ui = playing();
        ui.view = ended();
        ui.playEvents(ui.view, { over: false });
        vi.advanceTimersByTime(1000);
        expect(play).toHaveBeenCalledWith('win');
    });
});
