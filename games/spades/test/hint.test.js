import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（ビッドの目安と、この札を出す）', () => {
    it.each([1, 2])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed);
        for (let i = 0; i < 4000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('ビッドの番には、ビッドの目安を出す。出す番には、出せる札を出す', () => {
        const game = makeGame(3);
        const bid = suggest(game, game.turn);
        expect(bid.type).toBe('bid');
        expect(bid.bid).toBeGreaterThanOrEqual(0);
        while (game.phase === 'bid') game.applyCommand(game.turn, suggest(game, game.turn));
        const play = suggest(game, game.turn);
        expect(play.type).toBe('play');
        expect(game.legalFor(game.turn)).toContain(play.card);
    });

    it('操作する番でない人には出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, (game.turn + 1) % 4)).toBe(null);
        expect(game.applyCommand(game.turn, suggest(game, game.turn))).toBe(true);
    });
});
