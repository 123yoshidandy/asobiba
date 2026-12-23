import { describe, it, expect } from 'vitest';
import { city, setupGame, id } from './helpers.js';

describe('建てられない理由', () => {
    it('建てられないときだけ理由が出て、判定と食い違わない', () => {
        const game = setupGame({ cities: [city('giza', 'A', ['baths'], { coins: 0 }), city('rhodes'), city('alexandria')], hands: [['baths', 'tavern#4'], ['altar', 'theater'], ['stockade', 'pawnshop#4']] });
        game.hands.forEach((hand, seat) => hand.forEach(card => {
            expect(game.buildBlocker(seat, card) === null).toBe(game.buildOptions(seat, card) !== null);
        }));
        game.players.forEach((_, seat) => expect(game.wonderBlocker(seat) === null).toBe(game.wonderOptions(seat) !== null));
        expect(game.buildBlocker(0, id('baths'))).toBe('same');
    });
});
