import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（ビッドの目安・この札を出す）', () => {
    it.each([1, 2])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, 4, { rounds: 'short' });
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
        expect(suggest(game, 0)).toBe(null);
        expect(suggest(game, 1).type).toBe('bid');
    });

    it('宣言の番には宣言の目安、出す番には出せる札を返す', () => {
        const game = makeGame(3, 3);
        game.players[1].hand = ['9H'];
        for (let i = 0; i < 3; i++) game.applyCommand(game.turn, suggest(game, game.turn));
        expect(game.phase).toBe('play');
        const seat = game.turn;
        const command = suggest(game, seat);
        expect(command.type).toBe('play');
        expect(game.legalFor(seat)).toContain(command.card);
    });
});
