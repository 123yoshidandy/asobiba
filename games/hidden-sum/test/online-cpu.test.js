import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

describe('オンラインのつよい CPU', () => {
    it('人が脱落したあとも、手元と同じ手で終局まで進む', () => {
        const players = Array.from({ length: 8 }, (_, i) => ({ id: i, name: `p${i}`, isCPU: i > 0 }));
        const game = new Game(players, { seed: 1 });
        game.cpuLevel = 'strong';
        let after = 0;
        for (let n = 0; n < 3000 && !game.isOver(); n++) {
            if (game.current === 0) {
                game.applyCommand(0, chooseCpuCommand(game, 0, PROFILES.easy));
                continue;
            }
            const expected = chooseCpuCommand(game, game.current, PROFILES.strong);
            expect(definition.cpu.step(game)).toBe(true);
            expect(game.commands.at(-1).command).toEqual(expected);
            if (!game.alive(0)) after++;
        }
        expect(game.isOver()).toBe(true);
        expect(after).toBeGreaterThan(0);
    });
});
