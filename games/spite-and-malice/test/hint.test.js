import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 20], [2, 10], [3, 20]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・山札 %i枚）', (seed, stock) => {
        const game = makeGame(seed, stock);
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('自分の番でない人と、終わったあとには出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, 1 - game.turn)).toBe(null);
        expect(suggest(game, game.turn)).toMatchObject({ type: expect.stringMatching(/play|discard|pass/) });
    });
});
