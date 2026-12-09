import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, undo, trayPieces, mixSeed } from '../public/js/game.js';

// トレイのピースから、シードで決まる順に選んで、steps 枚はめる
function playRandomly(seed, steps, count = 48) {
    const game = createGame({ seed, count });
    let pick = mixSeed(seed, 0);
    for (let i = 0; i < steps && !game.won; i++) {
        pick = mixSeed(pick, i);
        const pieces = trayPieces(game);
        applyCommand(game, { type: 'place', piece: pieces[pick % pieces.length] });
    }
    return game;
}

describe('記録からの再現', () => {
    it('問題と操作の列から、同じ局面になる', () => {
        for (let i = 1; i <= 20; i++) {
            const game = playRandomly(i * 37, 5 + i);
            expect(game.commands.length).toBeGreaterThan(0);
            const again = replay({ seed: game.seed, count: game.count, picture: game.picture, commands: game.commands });
            expect(again).toEqual(game);
        }
    });

    it('全部はめた記録からも、上がった局面になる', () => {
        const game = playRandomly(5, 96, 96);
        expect(game.won).toBe(true);
        expect(replay({ seed: game.seed, count: game.count, picture: game.picture, commands: game.commands })).toEqual(game);
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, 30, 96);
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, count: game.count, picture: game.picture, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('操作のないときは、始めの局面になる', () => {
        expect(replay({ seed: 9, count: 12 })).toEqual(createGame({ seed: 9, count: 12 }));
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, count: 12, commands: [{ type: 'place', piece: 3 }, { type: 'place', piece: 3 }] })).toThrow();
        expect(() => replay({ seed: 1, count: 12, commands: [{ type: 'place', piece: 99 }] })).toThrow();
    });

    it('元に戻すと、1つ前の局面になる（何枚でも）', () => {
        let game = playRandomly(8, 10, 24);
        for (let i = 0; i < 10; i++) {
            const before = undo(game);
            expect(before.commands).toHaveLength(game.commands.length - 1);
            expect(before).toEqual(replay({ seed: game.seed, count: game.count, picture: game.picture, commands: game.commands.slice(0, -1) }));
            expect(before.remaining).toBe(game.remaining + 1);
            game = before;
        }
        expect(game.commands).toHaveLength(0);
        expect(undo(game)).toBeNull();
    });

    it('上がったあとでも、元に戻せる', () => {
        const game = playRandomly(3, 12, 12);
        expect(game.won).toBe(true);
        const before = undo(game);
        expect(before.won).toBe(false);
        expect(before.remaining).toBe(1);
    });
});
