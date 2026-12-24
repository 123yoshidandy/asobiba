import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { players } from './helpers.js';

// 全員 CPU にして、CPU の番が予約される状態を作る
const make = () => new LocalGameController({ players: players(true), options: { seed: 3 }, level: 'easy' });

describe('窓を開いている間の一時停止', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('止めている間は CPU が出さず、再開すると1手ずつ進む', () => {
        const controller = make();
        controller.pause();
        vi.advanceTimersByTime(30000);
        expect(controller.game.commands.length).toBe(0);
        controller.resume();
        controller.resume(); // 2回呼んでも、二重に予約しない
        vi.advanceTimersByTime(1700); // 1手目は最長1.6秒、2手目は早くても1.8秒後
        expect(controller.game.commands.length).toBe(1);
        controller.stop();
    });
});
