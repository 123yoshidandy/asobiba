import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

describe('オンラインのつよい CPU', () => {
    it('手元と同じ手で打つ', () => {
        const game = new Game([0, 1].map(i => ({ id: `p${i}`, name: `p${i}`, isCPU: true })), { seed: 1, size: 3 });
        game.level = 'strong';
        while (!game.isOver()) {
            const copy = definition.restore(definition.persist(game));
            runCpuStep(copy, copy.current, PROFILES.strong);
            expect(definition.cpu.step(game)).toBe(true);
            expect(game.commands.at(-1)).toEqual(copy.commands.at(-1));
        }
    });
});
