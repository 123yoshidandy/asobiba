import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, { rounds: 3, rules: { open: seed === 2 } });
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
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
        const seat = game.actors()[0];
        expect(suggest(game, (seat + 1) % 5)).toBe(null);
        expect(suggest(game, seat)).not.toBe(null);
    });

    it('ジョーカーで始めるときは、出させるマークも示す', () => {
        const game = makeGame(4, { rounds: 3 });
        let seen = false;
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const command = suggest(game, seat);
            if (command.card === 'JO' && game.trick.length === 0) {
                expect(command.suit).toBeTruthy();
                seen = true;
            }
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(seen || game.isOver()).toBe(true);
    });
});
