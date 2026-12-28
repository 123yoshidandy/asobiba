import { describe, it, expect } from 'vitest';
import { expeditionPayment } from '../public/js/game.js';
import { CARDS } from '../public/js/cards.js';
import { newGame, find } from './helpers.js';

describe('最後の1枚を取った直後の遠征', () => {
    it('手番の人は、雇った人物で遠征を果たしてから次の人に移る', () => {
        const game = newGame(3);
        const [first, second] = find({ kind: 'person', role: 'captain' }, 2);
        const expedition = CARDS.find(c => c.kind === 'expedition' && c.needs.join() === 'anchor,anchor').id;
        game.players[0].display = [first];
        game.expeditions = [expedition];
        game.harbor = [second];
        game.players[0].coins = game.deck.splice(0, 10);
        game.beginTrade();
        game.applyCommand(0, { type: 'take', card: second });
        expect(game.actors()).toEqual([0]);
        expect(expeditionPayment(game.players[0], expedition)).not.toBeNull();
        expect(game.applyCommand(0, { type: 'claim', card: expedition })).toBe(true);
        expect(game.players[0].expeditions).toEqual([expedition]);
        expect(game.actors()).not.toEqual([0]);
    });
});
