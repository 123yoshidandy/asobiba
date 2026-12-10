import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2], [2, 3], [3, 4]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, count);
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('自分の番でない人には出さない。出すのは、持っている数字と相手を選んだ「たずねる」', () => {
        const game = makeGame(3);
        expect(suggest(game, 1)).toBe(null);
        const command = suggest(game, game.turn);
        expect(command).toMatchObject({ type: 'ask' });
        expect(game.players[game.turn].hand.some(c => c[0] === command.rank)).toBe(true);
        expect(game.targets()).toContain(command.target);
    });

    it('終わったあとは出さない', () => {
        const game = makeGame(4, 2);
        while (!game.isOver()) game.applyCommand(game.turn, suggest(game, game.turn));
        expect(suggest(game, 0)).toBe(null);
    });
});
