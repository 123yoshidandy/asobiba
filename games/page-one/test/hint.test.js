import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed);
        for (let i = 0; i < 20000 && !game.isOver(); i++) {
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
        expect(suggest(game, 0).type).toBe('play');
    });

    it('出せる札がなければ「引く」をすすめる', () => {
        const game = makeGame(3, 3);
        game.players[0].hand = ['7C', '2D'];
        game.players[1].hand = ['9H', '5S'];
        game.applyCommand(0, { type: 'play', card: '7C', declare: true });
        expect(suggest(game, 1)).toEqual({ type: 'draw' });
    });
});
