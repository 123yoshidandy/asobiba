import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalMoves, replay, MODE_IDS } from '../public/js/game.js';
import { playRandomly } from './helpers.js';

describe('記録からの再現', () => {
    it('問題と操作の列から、同じ局面になる（連鎖・特別な和菓子をはさんでも）', () => {
        for (const mode of MODE_IDS) {
            for (let i = 1; i <= 12; i++) {
                const game = playRandomly(i * 37, 30, mode);
                expect(game.commands.length).toBeGreaterThan(0);
                const again = replay({ seed: game.seed, mode: game.mode, commands: game.commands });
                expect(again).toEqual(game);
            }
        }
    });

    it('保存した形（JSON）からも、同じ局面になる', () => {
        const game = playRandomly(42, 25, 'time');
        const saved = JSON.parse(JSON.stringify({ seed: game.seed, mode: game.mode, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
    });

    it('end の操作も記録に入り、再現すると終わっている', () => {
        const game = playRandomly(7, 10, 'relax');
        applyCommand(game, { type: 'end' });
        expect(game.commands.at(-1)).toEqual({ type: 'end' });
        const again = replay({ seed: game.seed, mode: game.mode, commands: game.commands });
        expect(again.over).toBe(true);
        expect(again).toEqual(game);
    });

    it('手数制限の最後まで進めても、同じ局面になる', () => {
        const game = playRandomly(11, 100, 'moves');
        expect(game.over).toBe(true);
        expect(replay({ seed: game.seed, mode: 'moves', commands: game.commands })).toEqual(game);
    });

    it('操作のないときは、始めの局面になる', () => {
        expect(replay({ seed: 9, mode: 'relax' })).toEqual(createGame({ seed: 9, mode: 'relax' }));
    });

    it('並ばない入れ替えは記録に入らない（手数も減らない）', () => {
        const game = createGame({ seed: 3, mode: 'moves' });
        const legal = new Set(legalMoves(game).map(m => `${m.a},${m.b}`));
        const bad = Array.from({ length: game.tiles.length - 1 }, (_, a) => ({ a, b: a + 1 })).find(m => (m.a + 1) % 7 !== 0 && !legal.has(`${m.a},${m.b}`));
        expect(applyCommand(game, { type: 'swap', ...bad }).ok).toBe(false);
        expect(game.commands).toEqual([]);
        expect(game.moves).toBe(0);
    });

    it('記録に正しくない操作があれば、投げる', () => {
        expect(() => replay({ seed: 1, mode: 'moves', commands: [{ type: 'swap', a: 0, b: 0 }] })).toThrow();
        expect(() => replay({ seed: 1, mode: 'moves', commands: [{ type: 'jump' }] })).toThrow();
    });
});
