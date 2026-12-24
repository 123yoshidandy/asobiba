import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';
import { players } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = new Game(players(3), { seed });
        for (let i = 0; i < 1000 && !game.isOver(); i++) {
            const seat = game.turn;
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('手番でない人には出さない', () => {
        const game = new Game(players(3), { seed: 5 });
        expect(suggest(game, (game.turn + 1) % 3)).toBe(null);
    });
});
