import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2], [2, 3], [3, 6]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, count);
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            const before = snapshot(game);
            const command = suggest(game, game.turn);
            expect(snapshot(game)).toBe(before);
            expect(game.applyCommand(game.turn, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('番でない人と、終わったあとには出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, 1)).toBe(null);
        game.phase = 'end';
        expect(suggest(game, 0)).toBe(null);
    });

    it('選んだ強さに左右されない。先の目（シード）にも左右されない', () => {
        const a = makeGame(5);
        const b = makeGame(6);
        b.options.cpuLevel = 'easy';
        for (const game of [a, b]) Object.assign(game, { rolled: [1, 2, 3, 3, 4, 5, 6, 6], phase: 'pick' });
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });
});
