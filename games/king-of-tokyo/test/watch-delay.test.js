import { describe, it, expect } from 'vitest';
import LocalGameController, { CPU_STEP_DELAY_MS } from '../public/js/game-controller.js';

describe('CPU の間', () => {
    it('人が退場したあとは、短い間で進める', () => {
        const controller = new LocalGameController({ players: [{ name: 'a', isCPU: false }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }], options: { seed: 1 } });
        controller.stop();
        expect(controller.delay()).toBeGreaterThanOrEqual(CPU_STEP_DELAY_MS);
        controller.game.players[controller.humanSeat].alive = false;
        expect(controller.delay()).toBeLessThan(CPU_STEP_DELAY_MS);
        controller.stop();
    });
});
