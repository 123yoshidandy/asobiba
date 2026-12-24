// 引き分けの予告：2回目の局面と、手数の上限の手前で知らせる
import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { RED, BLACK, KING, ROOK } from '../public/js/rules.js';
import { gameWith, boardOf, sq, move } from './helpers.js';

describe('引き分けの予告', () => {
    it('同じ局面が2回目で知らせて、3回目で引き分け', () => {
        const game = gameWith(boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 5, 0], [ROOK, BLACK, 4, 8]]));
        const cycle = [[sq(5, 0), sq(6, 0)], [sq(4, 8), sq(3, 8)], [sq(6, 0), sq(5, 0)], [sq(3, 8), sq(4, 8)]];
        for (let n = 0; n < 8; n++) {
            const step = cycle[n % cycle.length];
            move(game, ...step);   // 指せなければ例外
            if (n + 1 < 4) expect(createGameView(game, 0).warning).toBeNull();
            if (n + 1 === 4) expect(createGameView(game, 0).warning).toBe('同じ局面が2回目（3回目で千日手）');
        }
        expect(game.endReason).toBe('repeat');
        expect(createGameView(game, 0).warning).toBeNull();
    });

    it('手数の上限まであと1手で知らせて、その手で引き分け', () => {
        const game = gameWith(boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 5, 0], [ROOK, BLACK, 4, 8]]));
        const cycle = [[sq(5, 0), sq(6, 0)], [sq(4, 8), sq(3, 8)], [sq(6, 0), sq(5, 0)], [sq(3, 8), sq(4, 8)]];
        game.sinceCapture = 119;
        expect(createGameView(game, 0).warning).toBe('駒を取らなければ、あと1手で引き分け');
        const step = cycle[0];
        move(game, ...step);
        expect(game.endReason).toBe('norun');
    });
});
