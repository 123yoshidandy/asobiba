import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';

const players = [{ name: 'CPU1', isCPU: true }, { name: 'あお', isCPU: false }];

afterEach(() => vi.useRealTimers());

describe('窓を開いている間の CPU', () => {
    it('pause の間は CPU の番が進まず、resume で1回だけ予約して続きから進む', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController({ players, options: { seed: 3 }, level: 'normal' });
        controller.scheduleCpu();
        controller.pause();
        controller.scheduleCpu();
        vi.advanceTimersByTime(10000);
        expect(controller.game.commands).toHaveLength(0);
        controller.resume();
        controller.resume();
        vi.advanceTimersByTime(2000);
        expect(controller.game.commands).toHaveLength(1);
        controller.stop();
    });
});

describe('「もう一度」の設定', () => {
    it('今の対局の人・相手・強さで作り、シードは引き継がない', () => {
        const controller = new LocalGameController({ players, options: { seed: 3 }, level: 'strong' });
        expect(controller.rematchSetup('easy')).toEqual({ players, options: {}, level: controller.level });
        controller.stop();
    });

    it('保存に強さが無いときは、タイトルの強さで補う', () => {
        const controller = new LocalGameController({ players, options: { seed: 3 }, commands: [] });
        expect(controller.rematchSetup('easy').level).toBe('easy');
        controller.stop();
    });
});
