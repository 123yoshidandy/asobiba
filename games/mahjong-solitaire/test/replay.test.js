import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, replay, undo, mixSeed } from '../public/js/game.js';

// できる操作から、シードで決まる順に選んで進める（ときどき並べ替える）
function playRandomly(seed, steps, layout = 'turtle') {
    const game = createGame({ seed, layout, maxShuffles: 3 });
    let pick = mixSeed(seed, 0);
    for (let i = 0; i < steps && !game.won; i++) {
        pick = mixSeed(pick, i);
        const commands = legalCommands(game);
        if (!commands.length || (i % 11 === 10 && game.shuffles < game.maxShuffles)) {
            if (!applyCommand(game, { type: 'shuffle' }).ok) break;
            continue;
        }
        applyCommand(game, commands[pick % commands.length]);
    }
    return game;
}

describe('記録からの再現', () => {
    it('問題と操作の列から、同じ局面になる（並べ替えをはさんでも）', () => {
        for (let i = 1; i <= 20; i++) {
            const game = playRandomly(i * 37, 40);
            expect(game.commands.length).toBeGreaterThan(0);
            const again = replay({ seed: game.seed, layout: game.layout, maxShuffles: game.maxShuffles, commands: game.commands });
            expect(again).toEqual(game);
        }
    });

    it('並べ替えが記録に入る', () => {
        const game = playRandomly(5, 40);
        expect(game.commands.some(c => c.type === 'shuffle')).toBe(true);
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, 30, 'pyramid');
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, layout: game.layout, maxShuffles: game.maxShuffles, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('操作のないときは、始めの局面になる', () => {
        expect(replay({ seed: 9, layout: 'small', maxShuffles: 3 })).toEqual(createGame({ seed: 9, layout: 'small', maxShuffles: 3 }));
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, layout: 'small', maxShuffles: 3, commands: [{ type: 'remove', a: 0, b: 0 }] })).toThrow();
        expect(() => replay({ seed: 1, layout: 'small', maxShuffles: 0, commands: [{ type: 'shuffle' }] })).toThrow();
    });

    it('元に戻すと、1つ前の局面になる（並べ替えも戻る）', () => {
        const game = playRandomly(8, 40);
        const last = game.commands.at(-1);
        const before = undo(game);
        expect(before.commands).toHaveLength(game.commands.length - 1);
        expect(before).toEqual(replay({ seed: game.seed, layout: game.layout, maxShuffles: game.maxShuffles, commands: game.commands.slice(0, -1) }));
        if (last.type === 'shuffle') expect(before.shuffles).toBe(game.shuffles - 1);
        expect(undo(createGame({ seed: 1 }))).toBeNull();
    });
});
