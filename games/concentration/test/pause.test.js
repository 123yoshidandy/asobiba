import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';

const setup = { players: [{ name: 'P1', isCPU: false }], options: { seed: 1, count: 24 } };

describe('一時停止とヒントの印', () => {
    afterEach(() => vi.useRealTimers());

    it('止めている間は、タイムを数えない', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(setup);
        controller.send({ type: 'flip', index: 0 });
        vi.advanceTimersByTime(1000);
        controller.pause();
        vi.advanceTimersByTime(5000);
        expect(controller.elapsedMs()).toBe(1000);
        controller.resume();
        vi.advanceTimersByTime(500);
        expect(controller.elapsedMs()).toBe(1500);
        controller.stop();
    });

    it('ヒントを使ったことは、続きからにも残る', () => {
        const controller = new LocalGameController(setup);
        controller.useHint();
        expect(new LocalGameController({ ...controller.game.persist(), hinted: controller.hinted }).hinted).toBe(true);
    });
});
