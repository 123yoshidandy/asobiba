import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, replay, mixSeed } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// できる操作から、シード付きの乱数で選んで進める
function playRandomly(seed, options, steps) {
    const game = createGame({ seed, ...options });
    const random = createRandom(seed ^ 0x5bd1e995);
    for (let i = 0; i < steps && game.phase !== 'over'; i++) {
        const commands = legalCommands(game);
        if (!commands.length) break;
        applyCommand(game, commands[Math.floor(random() * commands.length)]);
    }
    return game;
}

const optionsOf = (game) => ({ rounds: game.rounds, paytable: game.paytable, double: game.double, fixedBet: game.fixedBet });

describe('記録からの再現', () => {
    it.each([false, true])('シード・設定・操作の列から、同じ局面になる（ダブルアップ %s）', (double) => {
        for (let i = 0; i < 20; i++) {
            const game = playRandomly(mixSeed(1234, i), { rounds: 50, double }, 200);
            expect(game.commands.length).toBeGreaterThan(0);
            expect(replay({ seed: game.seed, ...optionsOf(game), commands: game.commands })).toEqual(game);
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, { rounds: 100, paytable: '8/5', double: true }, 150);
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, ...optionsOf(game), commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('終わりまで進んだ記録も、同じ局面（結果・履歴）になる', () => {
        const game = playRandomly(7, { rounds: 50 }, 10000);
        expect(game.phase).toBe('over');
        const again = replay({ seed: game.seed, ...optionsOf(game), commands: game.commands });
        expect(again).toEqual(game);
        expect(again.history).toEqual(game.history);
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, commands: [{ type: 'draw', holds: [] }] })).toThrow();
    });
});
