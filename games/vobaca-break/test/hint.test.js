import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('両者がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed);
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    }, 60000);

    it('番でない人には出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, 1 - game.actors()[0])).toBe(null);
    });
});
