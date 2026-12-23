import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('CPU が進まないとき', () => {
    it('代わりの手も断られたら3回で予約をやめ、始め直すと進む', () => {
        vi.useFakeTimers();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const errors = [];
        const setup = { players: [{ name: 'CPU1', isCPU: true }, { name: 'CPU2', isCPU: true }], level: 'easy', seed: 1 };
        const controller = new LocalGameController(setup, { onError: (m) => errors.push(m) });
        vi.spyOn(controller.game, 'applyCommand').mockReturnValue(false);
        controller.scheduleCpu();
        vi.advanceTimersByTime(60000);
        expect(errors).toHaveLength(1);
        expect(vi.getTimerCount()).toBe(0);
        controller.stop();

        const restarted = new LocalGameController(setup);
        restarted.scheduleCpu();
        vi.advanceTimersByTime(5000);
        expect(restarted.game.commands.length).toBeGreaterThan(0);
        restarted.stop();
    });
});
