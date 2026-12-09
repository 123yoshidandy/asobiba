import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, setup } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 3], [2, 4], [3, 5]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, { count });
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
        expect(suggest(game, (game.turn + 1) % 4)).toBe(null);
        expect(suggest(game, game.turn)).not.toBe(null);
    });

    it('いまの手札で出せる組があれば、その組を勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['4S', '4H', '4D', 'KC', '9H', '2C', '8D']] });
        expect(suggest(game, 0)).toEqual({ type: 'meld', cards: ['4S', '4H', '4D'] });
    });
});
