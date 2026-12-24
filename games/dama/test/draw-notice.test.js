// 引き分けの予告：2回目の局面と、手数の上限の手前で知らせる
import { describe, it, expect } from 'vitest';
import { createGameView, drawNotice } from '../public/js/game-view.js';
import { gameWith, boardOf, pathOf, move } from './helpers.js';

describe('引き分けの予告', () => {
    it('同じ局面が2回目で知らせて、3回目で引き分け', () => {
        const game = gameWith(boardOf([], [], [[4, 4]], [[0, 0]]));
        const cycle = [pathOf([4, 4], [4, 3]), pathOf([0, 0], [0, 1]), pathOf([4, 3], [4, 4]), pathOf([0, 1], [0, 0])];
        for (let n = 0; n < 8; n++) {
            const step = cycle[n % cycle.length];
            move(game, ...step);   // 指せなければ例外
            if (n + 1 < 4) expect(drawNotice(createGameView(game, 0))).toBe('');
            if (n + 1 === 4) expect(drawNotice(createGameView(game, 0))).toBe('同じ局面が2回目（もう1回で引き分け）');
        }
        expect(game.winReason).toBe('repeat');
        expect(drawNotice(createGameView(game, 0))).toBe('');
    });

    it('手数の上限まであと1手で知らせて、その手で引き分け', () => {
        const game = gameWith(boardOf([], [], [[4, 4]], [[0, 0]]));
        const cycle = [pathOf([4, 4], [4, 3]), pathOf([0, 0], [0, 1]), pathOf([4, 3], [4, 4]), pathOf([0, 1], [0, 0])];
        game.quiet = 39;
        expect(drawNotice(createGameView(game, 0))).toBe('取りも前進もなければ、あと1手で引き分け');
        const step = cycle[0];
        move(game, ...step);
        expect(game.winReason).toBe('quiet');
    });

    it('repeat などのないビューでは、知らせない', () => {
        expect(drawNotice({ over: false })).toBe('');
    });
});
