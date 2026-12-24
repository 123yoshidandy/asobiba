import { describe, it, expect } from 'vitest';
import { createGame, replay } from '../public/js/game.js';
import { play } from './helpers.js';

describe('記録からの再現', () => {
    it('同じ種と同じ操作なら、同じ結果になる', () => {
        for (const level of ['easy', 'strong']) {
            const state = play(createGame(12, level), 4000);
            expect(replay(12, level, state.log, state.frame)).toEqual(state);
        }
    });
});
