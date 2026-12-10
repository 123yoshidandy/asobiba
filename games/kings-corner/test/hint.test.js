import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, setup } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, { rounds: 1 }, 3);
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
        expect(suggest(game, (seat + 1) % 2)).toBe(null);
        expect(suggest(game, seat)).toBeTruthy();
    });

    it('出せる手の中から選ぶ（番を終えてもよい）。出せる手がなければ番を終える', () => {
        const game = makeGame(7);
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const command = suggest(game, seat);
            // 出せる手があっても、あえて番を終えることはある（相手に使われやすい形を残さないため）
            if (command.type !== 'end') expect(game.movesFor(seat)).toContainEqual(command);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        const stuck = makeGame(1);
        setup(stuck, { piles: { 0: ['8S'], 1: ['8S'], 2: ['8S'], 3: ['8S'] }, hands: [['2C'], ['3C']], deck: ['5C'] });
        expect(suggest(stuck, 0)).toEqual({ type: 'end' });
    });
});
