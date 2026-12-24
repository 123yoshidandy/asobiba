import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';
import { players, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2], [2, 3], [3, 4]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = new Game(players(count), { seed });
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            const before = snapshot(game);
            const command = suggest(game, game.turn);
            expect(snapshot(game)).toBe(before);
            expect(game.applyCommand(game.turn, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('番でない人と、終わったあとには出さない', () => {
        const game = new Game(players(2), { seed: 3 });
        expect(suggest(game, 1 - game.turn)).toBe(null);
        game.phase = 'end';
        expect(suggest(game, game.turn)).toBe(null);
    });

    it('選んだ強さに左右されない', () => {
        const a = new Game(players(3), { seed: 5 });
        const b = new Game(players(3), { seed: 5 });
        b.options.cpuLevel = 'easy';
        expect(suggest(a, a.turn)).toEqual(suggest(b, b.turn));
    });
});
