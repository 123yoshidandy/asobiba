// 引き分けの予告：2回目の局面と、手数の上限の手前で知らせる
import { describe, it, expect } from 'vitest';
import { createGameView, drawNotice } from '../public/js/game-view.js';
import { newGame, setPosition, move } from './helpers.js';

describe('引き分けの予告', () => {
    it('同じ局面が2回目で知らせて、3回目で引き分け', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, e5: 1, c3: 1, e2: 1, a1: 2, e1: 2, b4: 2, d2: 2 });
        game.recordPosition();
        const cycle = [[0, 'a5', 'a4'], [1, 'e1', 'd1'], [0, 'a4', 'a5'], [1, 'd1', 'e1']];
        for (let n = 0; n < 8; n++) {
            const step = cycle[n % cycle.length];
            expect(move(game, ...step), `${n}`).toBe(true);
            if (n + 1 < 4) expect(drawNotice(createGameView(game, 0))).toBe('');
            if (n + 1 === 4) expect(drawNotice(createGameView(game, 0))).toBe('同じ局面が2回目（もう1回で引き分け）');
        }
        expect(game.reason).toBe('repeat');
        expect(drawNotice(createGameView(game, 0))).toBe('');
    });

    it('手数の上限まであと1手で知らせて、その手で引き分け', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, e5: 1, c3: 1, e2: 1, a1: 2, e1: 2, b4: 2, d2: 2 });
        game.recordPosition();
        const cycle = [[0, 'a5', 'a4'], [1, 'e1', 'd1'], [0, 'a4', 'a5'], [1, 'd1', 'e1']];
        game.moveTurns = 149;
        expect(drawNotice(createGameView(game, 0))).toBe('動かす番は、あと1番で引き分け');
        const step = cycle[0];
        expect(move(game, ...step)).toBe(true);
        expect(game.reason).toBe('limit');
    });

    it('repeat などのないビューでは、知らせない', () => {
        expect(drawNotice({ over: false })).toBe('');
    });
});
