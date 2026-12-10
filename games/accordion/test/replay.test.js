import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, replay, undo, mixSeed } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// できる操作から、シード付きの乱数で選んで進める
function playRandomly(seed, steps) {
    const game = createGame({ seed });
    const random = createRandom(seed ^ 0x5bd1e995);
    for (let i = 0; i < steps && !game.won; i++) {
        const commands = legalCommands(game);
        if (!commands.length) break;
        applyCommand(game, commands[Math.floor(random() * commands.length)]);
    }
    return game;
}

describe('記録からの再現', () => {
    it('シードと操作の列から、同じ局面になる', () => {
        for (let i = 0; i < 30; i++) {
            const game = playRandomly(mixSeed(1234, i), 60);
            expect(game.commands.length).toBeGreaterThan(0);
            expect(replay({ seed: game.seed, commands: game.commands })).toEqual(game);
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, 40);
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, commands: [{ type: 'move', from: 0, to: 1 }] })).toThrow();
    });

    it('1手戻すと、1手前の局面になる。戻すものがなければ null', () => {
        const game = createGame({ seed: 5 });
        expect(undo(game)).toBeNull();
        const played = playRandomly(5, 3);
        const before = undo(played);
        expect(before.commands).toEqual(played.commands.slice(0, -1));
        expect(replay({ seed: 5, commands: before.commands })).toEqual(before);
    });
});
