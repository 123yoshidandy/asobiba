import { describe, it, expect } from 'vitest';
import { createGame, replay } from '../public/js/game.js';
import { playOut } from './helpers.js';

describe('記録からの再現', () => {
    it('操作の記録から、同じ局面になる', () => {
        for (const seed of [3, 7, 21]) {
            const state = playOut(createGame(seed));
            expect(replay(seed, state.commands)).toEqual(state);
        }
    });

    it('途中まででも再現できる', () => {
        const state = playOut(createGame(4), 80);
        expect(replay(4, state.commands)).toEqual(state);
    });
});
