import { describe, it, expect } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { autoArrange } from '../public/js/cpu-player.js';

const players = [{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }, { name: 'C', isCPU: true }];

describe('端末の受け渡し', () => {
    it('読み直した直後は、人が並べ終えていても渡す画面から始める', () => {
        const first = new LocalGameController({ players, options: {} });
        for (const seat of [0, 1]) expect(first.game.applyCommand(seat, { type: 'set', rows: autoArrange(first.game.hands[seat], false) })).toBe(true);
        const restored = new LocalGameController({ players, options: first.game.options, commands: first.game.commands });
        expect(restored.game.phase).toBe('set');
        expect(restored.needsHandoff()).toBe(true);
        restored.confirmHandoff();
        expect(restored.needsHandoff()).toBe(false);
    });
});
