import { describe, expect, it } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { positionKey, hashKey, GOAT_SIDE } from '../public/js/rules.js';
import { gameWith, boardOf } from './helpers.js';

describe('同じ局面の回数', () => {
    it('今の局面の回数を、ビューの repeats から引ける（画面の案内に使う）', () => {
        const game = gameWith(boardOf([[2, 2]], [[0, 0], [0, 4], [4, 0], [4, 4]]), { inHand: 0 });
        game.countPosition();
        const view = createGameView(game, 0);
        expect(view.repeats[hashKey(positionKey(view.board, GOAT_SIDE, view.inHand))]).toBe(2);
    });
});
