import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { totalOf } from '../public/js/cards.js';
import { EXAMPLES } from '../public/js/help-pictures.js';

const { mine, others, center } = EXAMPLES.deal;
const doubt = (bid) => {
    const game = new Game([0, 1, 2].map(id => ({ id, name: `P${id}` })), { seed: 1 });
    game.state.turn = 0;
    game.state.hands = [mine, ...others];
    game.state.center = center;
    expect(game.apply(0, { type: 'bid', value: bid })).toEqual({ type: 'bid', value: bid });
    game.apply(1, { type: 'doubt' });
    return game.state.lives;
};

describe('遊び方の図', () => {
    it('見本の合計と、命を失う人は、図の説明のとおり', () => {
        expect(totalOf([mine, ...others, center]).total).toBe(13);
        expect(doubt(EXAMPLES.bids[1])).toEqual([2, 3, 3]);
        expect(doubt(EXAMPLES.bids[0])).toEqual([3, 2, 3]);
    });
    it('最大→0 のあとに ×2', () => {
        expect(totalOf(EXAMPLES.special).total).toBe(10);
    });
});
