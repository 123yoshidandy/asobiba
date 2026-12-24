import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';
import { players } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2, 3])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = new Game(players(4), { seed });
        for (let i = 0; i < 1000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('決めたあとの人には出さない', () => {
        const game = new Game(players(3), { seed: 5 });
        game.applyCommand(0, { type: 'choose', go: true });
        expect(suggest(game, 0)).toBe(null);
    });
});
