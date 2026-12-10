import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, { goal: 'h1' });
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
        expect(suggest(game, 1 - seat)).toBe(null);
        expect(suggest(game, seat)).toBeTruthy();
    });

    it('出せる札の中から選ぶ（最初のスートを持っていれば、そのスート）', () => {
        const game = makeGame(7);
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const command = suggest(game, seat);
            if (command.type === 'play') expect(game.legalFor(seat)).toContain(command.card);
            else expect(['meld', 'pass']).toContain(command.type);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
    });
});
