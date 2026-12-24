import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 3], [2, 4], [3, 5]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, count);
        for (let i = 0; i < 6000 && !game.isOver(); i++) {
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
        const seat = game.actors()[0];
        game.applyCommand(seat, suggest(game, seat));
        const other = game.players.find(p => !game.actors().includes(p.id));
        expect(suggest(game, other.id)).toBe(null);
    });
});
