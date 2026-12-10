import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { meldShape } from '../public/js/game.js';
import { makeGame, setup } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2], [2, 3], [3, 4], [4, 2]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, { count, rounds: 3 });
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

    it('出せる組があれば、組を出すことを勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '9C', 'TC', 'JC', 'KD', '2H', 'AC']] });
        const command = suggest(game, 0);
        expect(command.type).toBe('meld');
        expect(meldShape(command.cards)).not.toBe(null);
    });

    it('出せる組がなければ、点の大きい札を捨てることを勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '9H', 'KC', '2D', 'AS']] });
        expect(suggest(game, 0)).toEqual({ type: 'discard', card: 'KC' });
    });
});
