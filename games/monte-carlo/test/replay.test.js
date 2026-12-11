import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, replay, mixSeed, remaining } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// できる操作から、シード付きの乱数で選んで、行き詰まるか上がるまで進める
function playRandomly(seed) {
    const game = createGame({ seed });
    const random = createRandom(seed ^ 0x5bd1e995);
    for (let i = 0; i < 100 && !game.won; i++) {
        const commands = legalCommands(game);
        if (!commands.length) break;
        applyCommand(game, commands[Math.floor(random() * commands.length)]);
    }
    return game;
}

describe('記録からの再現', () => {
    it('シードと操作の列から、同じ局面になる', () => {
        let moves = 0;
        for (let i = 0; i < 40; i++) {
            const game = playRandomly(mixSeed(1234, i));
            moves += game.commands.length;
            expect(replay({ seed: game.seed, commands: game.commands })).toEqual(game);
        }
        expect(moves).toBeGreaterThan(100);
    });

    it('どの局面でも、札は52枚のまま増えも減りもしない', () => {
        for (let i = 0; i < 40; i++) {
            const game = playRandomly(mixSeed(77, i));
            expect(remaining(game) + game.commands.length * 2).toBe(52);
            expect(game.grid.length).toBe(25);
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(mixSeed(42, 1));
        expect(game.commands.length).toBeGreaterThan(0);
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, commands: [{ type: 'remove', a: 0, b: 24 }] })).toThrow();
        expect(() => replay({ seed: 1, commands: [{ type: 'jump' }] })).toThrow();
    });
});
