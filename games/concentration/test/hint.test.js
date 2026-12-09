import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 52, 2], [2, 24, 1]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i枚・%i人）', (seed, count, size) => {
        const game = makeGame(seed, { count, size });
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('操作する番でない人には出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, (game.turn + 1) % 2)).toBe(null);
        expect(suggest(game, game.turn)).toMatchObject({ type: 'flip' });
    });
});
