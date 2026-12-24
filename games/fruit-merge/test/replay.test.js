import { describe, it, expect } from 'vitest';
import { applyCommand, replay, step } from '../public/js/game.js';
import { autoPlay, settle } from './helpers.js';

describe('記録からの再現', () => {
    it('同じシードと同じ操作なら、同じ結果になる', () => {
        const game = autoPlay(4, 80);
        expect(replay(game.seed, game.log, { frames: game.frame })).toEqual(game);
    });

    it('静まる前に次を落としても再現できる', () => {
        const game = autoPlay(8, 10);
        for (const x of [60, 300, 180, 90]) {
            applyCommand(game, { type: 'drop', x });
            for (let i = 0; i < 35; i++) step(game);
        }
        settle(game);
        expect(replay(game.seed, game.log, { frames: game.frame })).toEqual(game);
    });
});
