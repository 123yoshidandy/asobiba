import { describe, it, expect } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';

describe('端末の受け渡し', () => {
    it('局が替わったら、受け渡しを確かめ直す', () => {
        const controller = new LocalGameController({ players: [{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }], options: {} });
        const seat = controller.viewSeat();
        controller.confirmHandoff();
        expect(controller.needsHandoff()).toBe(false);
        controller.game.round++;
        expect(controller.viewSeat()).toBe(seat);
        expect(controller.needsHandoff()).toBe(true);
        controller.stop?.();
    });
});
