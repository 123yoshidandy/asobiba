import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('ヒント', () => {
    it('番の人の手札から1枚すすめる。番でなければ null', () => {
        const game = makeGame(8);
        const seat = game.turn;
        expect(game.players[seat].hand).toContain(suggest(game, seat).card);
        expect(suggest(game, 1 - seat)).toBeNull();
    });
});
