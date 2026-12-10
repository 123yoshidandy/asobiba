import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 1], [2, 3], [3, 5]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i局）', (seed, rounds) => {
        const game = makeGame(seed, { rounds });
        for (let i = 0; i < 6000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('操作する番でない人には出さない。叫ぶ番にも出す', () => {
        const game = makeGame(3);
        const other = (game.bidTurn + 1) % 3;
        expect(suggest(game, other)).toBe(null);
        expect(suggest(game, game.bidTurn)?.type).toBe('bid');
    });

    it('終わったゲームには出さない', () => {
        const game = makeGame(3);
        game.phase = 'end';
        expect(suggest(game, 0)).toBe(null);
    });
});
