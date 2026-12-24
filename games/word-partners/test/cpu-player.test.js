import { test, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, runCpuStep, chooseCommand, suggest } from '../public/js/cpu-player.js';

const cpus = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

test('どの強さも、最後まで進み、記録から再現できる', () => {
    for (const profile of Object.values(PROFILES)) {
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game(cpus, { seed });
            for (let i = 0; i < 300 && !game.isOver(); i++) expect(runCpuStep(game, game.actor(), profile), game.lastError).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(Game.replay(game.players, game.options, game.commands).result).toBe(game.result);
        }
    }
});

test('CPU は相手の色を見ない', () => {
    const game = new Game(cpus, { seed: 9 });
    const before = chooseCommand(game, 0, PROFILES.strong);
    game.keys[1] = [...game.keys[1]].reverse();
    expect(chooseCommand(game, 0, PROFILES.strong)).toEqual(before);
    expect(suggest(game, 1)).toBeNull();
});
