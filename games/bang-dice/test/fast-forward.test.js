import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LocalGameController, { CPU_FAST_DELAY_MS, CPU_STEP_DELAY_MS } from '../public/js/game-controller.js';
import { players } from './helpers.js';

describe('脱落したあとの早送り', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('早送りにすると、ふつうの間を待たずに CPU が打つ', () => {
        // 全員 CPU にして、CPU の番が続く状態を作る
        const controller = new LocalGameController({ players: players(4, true), options: { seed: 2 } });
        controller.fastForward();
        vi.advanceTimersByTime(CPU_STEP_DELAY_MS - 1);
        expect(controller.game.commands.length).toBeGreaterThan(1);
        expect(CPU_FAST_DELAY_MS).toBeLessThan(CPU_STEP_DELAY_MS);
        controller.stop();
    });
});
