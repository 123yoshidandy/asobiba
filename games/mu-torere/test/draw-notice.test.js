// 引き分けの予告：2回目の局面と、手数の上限の手前で知らせる
import { describe, it, expect } from 'vitest';
import { createGameView, drawNotice } from '../public/js/game-view.js';
import { newGame, move } from './helpers.js';

describe('引き分けの予告', () => {
    it('同じ局面が2回目で知らせて、3回目で引き分け', () => {
        const game = newGame([false, false]);
        const cycle = [[0, '4', '中'], [1, '5', '4'], [0, '中', '5'], [1, '4', '中'], [0, '5', '4'], [1, '中', '5']];
        for (let n = 0; n < 12; n++) {
            const step = cycle[n % cycle.length];
            expect(move(game, ...step), `${n}`).toBe(true);
            if (n + 1 < 6) expect(drawNotice(createGameView(game, 0))).toBe('');
            if (n + 1 === 6) expect(drawNotice(createGameView(game, 0))).toBe('同じ局面が2回目（もう1回で引き分け）');
        }
        expect(game.reason).toBe('repeat');
        expect(drawNotice(createGameView(game, 0))).toBe('');
    });

    it('repeat などのないビューでは、知らせない', () => {
        expect(drawNotice({ over: false })).toBe('');
    });
});
