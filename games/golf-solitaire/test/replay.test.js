import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, replay, mixSeed } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// できる操作から、シード付きの乱数で選んで進める（取れる手を多めに選ぶ）
function playRandomly(seed, wrap, steps) {
    const game = createGame({ seed, wrap });
    const random = createRandom(seed ^ 0x5bd1e995);
    for (let i = 0; i < steps && !game.won; i++) {
        const commands = legalCommands(game);
        if (!commands.length) break;
        const takes = commands.filter(command => command.type === 'take');
        const pool = takes.length && random() < 0.8 ? takes : commands;
        applyCommand(game, pool[Math.floor(random() * pool.length)]);
    }
    return game;
}

describe('記録からの再現', () => {
    it('シード・設定・操作の列から、同じ局面になる', () => {
        for (let i = 0; i < 30; i++) {
            const wrap = i % 2 === 1;
            const game = playRandomly(mixSeed(1234, i), wrap, 150);
            expect(game.commands.length).toBeGreaterThan(0);
            expect(replay({ seed: game.seed, wrap: game.wrap, commands: game.commands })).toEqual(game);
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, true, 120);
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, wrap: game.wrap, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, commands: [{ type: 'take', col: 9 }] })).toThrow();
        expect(() => replay({ seed: 1, commands: [{ type: 'jump' }] })).toThrow();
    });
});
