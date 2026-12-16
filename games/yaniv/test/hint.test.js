import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, setup } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2], [2, 3], [3, 4], [4, 5]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, { target: 50, count });
        for (let i = 0; i < 6000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('操作する番でない人には出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, 1)).toBe(null);
        expect(suggest(game, 0)).not.toBe(null);
    });

    it('ヤニブできる手札では、ヤニブを勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['AS', '2S', 'X1', 'AD', 'AC'], ['9S', '9H', '9D', 'KS', 'KH']] });
        expect(suggest(game, 0)).toEqual({ type: 'yaniv' });
    });

    it('捨てるなら、点の高い札を勧める。引くなら、低い端の札を勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', 'KC', '9H', '2D', 'AS'], ['2S', '3H', '9D', '4C', '5H']], pile: [['5D']] });
        expect(suggest(game, 0)).toEqual({ type: 'discard', cards: ['KC'] });
        game.applyCommand(0, { type: 'discard', cards: ['KC'] });
        game.pile = [{ seat: null, cards: ['2C'] }, { seat: 0, cards: ['AC'] }, { seat: 0, cards: ['KC'] }];
        expect(suggest(game, 0)).toEqual({ type: 'draw', from: 'discard', card: 'AC' });
    });
});
