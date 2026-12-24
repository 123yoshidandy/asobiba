import { describe, it, expect } from 'vitest';
import { replay, restore } from '../public/js/game.js';
import { autoPlay } from './helpers.js';

describe('記録からの再現', () => {
    it('同じシードと同じ操作なら、同じ結果になる', () => {
        const game = autoPlay(4, 'normal', 40);
        expect(replay(game.seed, game.difficulty, game.log)).toEqual(game);
        if (game.phase === 'play') expect(restore(JSON.parse(JSON.stringify(game)))).toEqual(game);
    });
});
