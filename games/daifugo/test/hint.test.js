import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, ALL_RULES } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 3, undefined], [2, 4, ALL_RULES], [3, 5, undefined]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count, rules) => {
        const game = makeGame(seed, { count, rules });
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
        const other = (game.turn + 1) % 4;
        expect(suggest(game, other)).toBe(null);
        expect(suggest(game, game.turn)).not.toBe(null);
    });
});
