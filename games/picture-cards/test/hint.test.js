import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, setup } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed);
        for (let i = 0; i < 200 && !game.isOver(); i++) {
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
        const other = (game.turn + 1) % 3;
        expect(suggest(game, other)).toBe(null);
        expect(suggest(game, game.turn).type).toBe('play');
    });

    it('「この札で取る」：取れる札があれば、点の高い取り方をすすめる', () => {
        const game = makeGame(3, 3);
        setup(game, { hands: [['KC', '3D'], ['5S', '6S'], ['4H', '8H']], field: ['KH', '2S', '3H'], turn: 0 });
        expect(suggest(game, 0)).toEqual({ type: 'play', card: 'KC', target: 'KH' });
    });
});
