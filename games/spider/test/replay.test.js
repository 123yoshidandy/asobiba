import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, replay, mixSeed } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// できる操作から、シード付きの乱数で選んで進める
function playRandomly(seed, suits, steps) {
    const game = createGame({ seed, suits });
    const random = createRandom(seed ^ 0x5bd1e995);
    for (let i = 0; i < steps && !game.won; i++) {
        const commands = legalCommands(game);
        if (!commands.length) break;
        applyCommand(game, commands[Math.floor(random() * commands.length)]);
    }
    return game;
}

describe('記録からの再現', () => {
    it.each([1, 2, 4])('シード・マークの種類の数・操作の列から、同じ局面になる（%i種類）', (suits) => {
        for (let i = 0; i < 20; i++) {
            const game = playRandomly(mixSeed(1234, i), suits, 200);
            expect(game.commands.length).toBeGreaterThan(0);
            expect(replay({ seed: game.seed, suits: game.suits, commands: game.commands })).toEqual(game);
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, 2, 150);
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, suits: game.suits, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, suits: 1, commands: [{ type: 'move', from: 0, to: 0, count: 1 }] })).toThrow();
    });
});
