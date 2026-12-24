import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 3], [2, 4], [3, 6]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, count);
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = game.commands.length;
            const command = suggest(game, seat);
            expect(game.commands.length).toBe(before);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('番でない人には出さない', () => {
        expect(suggest(makeGame(3), 1)).toBe(null);
    });
});
