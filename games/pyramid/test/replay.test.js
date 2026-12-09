import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, replay, mixSeed } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// できる操作から、シード付きの乱数で選んで進める（取れる手を多めに選ぶ）
function playRandomly(seed, redeals, steps) {
    const game = createGame({ seed, redeals });
    const random = createRandom(seed ^ 0x5bd1e995);
    for (let i = 0; i < steps && !game.won; i++) {
        const commands = legalCommands(game);
        if (!commands.length) break;
        const removes = commands.filter(command => command.type === 'remove');
        const pool = removes.length && random() < 0.8 ? removes : commands;
        applyCommand(game, pool[Math.floor(random() * pool.length)]);
    }
    return game;
}

describe('記録からの再現', () => {
    it.each([1, 2, 3, 0])('シード・めくり直しの回数・操作の列から、同じ局面になる（%i）', (redeals) => {
        for (let i = 0; i < 20; i++) {
            const game = playRandomly(mixSeed(1234, i), redeals, 150);
            expect(game.commands.length).toBeGreaterThan(0);
            expect(replay({ seed: game.seed, redeals: game.redeals, commands: game.commands })).toEqual(game);
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, 3, 120);
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, redeals: game.redeals, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, redeals: 2, commands: [{ type: 'remove', a: 'p0' }] })).toThrow();
        expect(() => replay({ seed: 1, redeals: 2, commands: [{ type: 'jump' }] })).toThrow();
    });
});
