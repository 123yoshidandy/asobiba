import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, rivalMoves } from '../public/js/game-view.js';

describe('相手の手と、主張できない理由', () => {
    const newGame = () => new Game([{ name: 'A' }, { name: 'B' }], { seed: 1 });

    it('自分が何かするまでの相手の手を、公開の出来事だけから返す', () => {
        const game = newGame();
        const seat = game.current;
        const card = game.players[seat].hand[0];
        game.applyCommand(seat, { type: 'play', card, stone: 0 });
        game.applyCommand(seat, { type: 'end' });
        const view = createGameView(game, 1 - seat);
        expect(rivalMoves(view).map(e => [e.type, e.card, e.stone])).toEqual([['play', card, 0]]);
        expect(view.players[seat].hand).toBe(null);
    });

    it('そろっていない石には理由を付けない', () => {
        expect(createGameView(newGame(), 0).claimReasons).toEqual({});
    });
});
