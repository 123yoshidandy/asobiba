import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { movesFrom, cellOf, ORANGE, VIOLET } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';
import { playMatch } from '../scripts/cpu-match.mjs';

describe('桂馬跳び', () => {
    it('前向きの桂馬だけで動き、相手の駒は取れて、味方には乗れない', () => {
        const board = Array(64).fill(0);
        board[cellOf(4, 3, 8)] = ORANGE;
        board[cellOf(3, 1, 8)] = VIOLET;
        board[cellOf(2, 2, 8)] = ORANGE;
        const moves = movesFrom(board, 8, ORANGE, cellOf(4, 3, 8), true);
        expect(moves.map(m => m.to).sort((a, b) => a - b)).toEqual([cellOf(2, 4, 8), cellOf(3, 1, 8), cellOf(3, 5, 8)]);
        expect(moves.find(m => m.to === cellOf(3, 1, 8)).capture).toBe(true);
    });

    it('設定のない部屋は、ふつうの動き', () => {
        const players = [{ name: 'A' }, { name: 'B' }];
        expect(definition.create({ players, settings: {} }).knight).toBe(false);
        expect(definition.create({ players, settings: { move: 'knight' } }).knight).toBe(true);
    });

    it('CPU どうしの対局が終わり、記録から再現できる', () => {
        for (const size of [6, 8]) {
            for (const levels of [['easy', 'easy'], ['normal', 'easy'], ['normal', 'normal']]) {
                const { game } = playMatch({ levels, seed: 5, size, knight: true });
                expect(game.isOver()).toBe(true);
                const { players, options, commands } = game.persist();
                expect(Game.replay(players, options, commands).board).toEqual(game.board);
            }
        }
    });
});
