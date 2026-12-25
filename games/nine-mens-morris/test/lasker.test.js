import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { playMatch } from '../scripts/cpu-match.mjs';
import { players, place, move } from './helpers.js';

describe('10の駒（ラスカー・モリス）', () => {
    it('手持ちがあっても動かせる。9の駒では動かせない', () => {
        for (const [men, ok] of [[10, true], [9, false]]) {
            const game = new Game(players([false, false]), men === 9 ? {} : { men });
            place(game, 0, 'a7');
            place(game, 1, 'g1');
            expect(move(game, 0, 'a7', 'd7')).toBe(ok);
        }
    });

    it('置かずに行き来すると、同じ局面の3回目で引き分け', () => {
        const game = new Game(players([false, false]), { men: 10 });
        place(game, 0, 'a7');
        place(game, 1, 'g1');
        for (let i = 0; i < 8 && !game.isOver(); i++) {
            const [from0, to0] = i % 2 ? ['d7', 'a7'] : ['a7', 'd7'];
            const [from1, to1] = i % 2 ? ['d1', 'g1'] : ['g1', 'd1'];
            move(game, 0, from0, to0);
            if (!game.isOver()) move(game, 1, from1, to1);
        }
        expect(game.reason).toBe('repeat');
    });

    it('部屋の設定で 10 を選べる', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: { men: '10' } });
        expect(game.hand).toEqual([10, 10]);
    });

    it('CPU どうしの対局が終わり、記録から再現できる', () => {
        for (const levels of [['easy', 'easy'], ['normal', 'normal'], ['strong', 'normal']]) {
            const { game } = playMatch({ levels, seed: 4, men: 10 });
            expect(game.isOver()).toBe(true);
            const { players: list, options, commands } = game.persist();
            expect(Game.replay(list, options, commands).board).toEqual(game.board);
        }
    });
});
