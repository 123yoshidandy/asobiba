import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, replay, mixSeed } from '../public/js/game.js';

// できる操作から、番号で決まる順に選んで進める
function playRandomly(number, steps) {
    const game = createGame({ number });
    let pick = mixSeed(number, 0);
    for (let i = 0; i < steps && !game.won; i++) {
        const commands = legalCommands(game);
        if (!commands.length) break;
        pick = mixSeed(pick, i);
        applyCommand(game, commands[pick % commands.length]);
    }
    return game;
}

describe('記録からの再現', () => {
    it('問題の番号と操作の列から、同じ局面になる', () => {
        for (let i = 1; i <= 20; i++) {
            const game = playRandomly(i * 37, 120);
            expect(game.commands.length).toBeGreaterThan(0);
            expect(replay({ number: game.number, commands: game.commands })).toEqual(game);
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, 100);
        const saved = JSON.parse(JSON.stringify({ number: game.number, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('操作のないときは、配ったままの局面になる', () => {
        expect(replay({ number: 9 })).toEqual(createGame({ number: 9 }));
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ number: 1, commands: [{ type: 'move', from: 'zz', to: 't0', count: 1 }] })).toThrow();
    });
});
