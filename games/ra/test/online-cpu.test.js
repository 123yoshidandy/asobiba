import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { runCpuStep } from '../public/js/cpu-player.js';

describe('オンラインのつよい CPU', () => {
    it('手元と同じ手で打つ', () => {
        const players = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `p${i}`, isCPU: true, cpuLevel: 'strong' }));
        const game = new Game(players, { seed: 1 });
        for (let n = 0; n < 20 && !game.isOver(); n++) {
            const copy = definition.restore(definition.persist(game));
            runCpuStep(copy);
            definition.cpu.step(game);
            expect(game.commands.at(-1)).toEqual(copy.commands.at(-1));
        }
    });
});
