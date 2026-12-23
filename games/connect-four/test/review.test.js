import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { reviewMoves, reviewView } from '../public/js/review.js';
import { newGame, playCols, snapshot } from './helpers.js';

describe('手順の見直し', () => {
    // 赤が下段に4つ並べて勝つ
    const finished = () => playCols(newGame(), [0, 0, 1, 1, 2, 2, 3]);

    it('終わるまでは出さない', () => {
        const game = playCols(newGame(), [0, 1]);
        expect(reviewMoves(createGameView(game, 0))).toBe(null);
    });

    it('1手ずつの盤を組み直し、対局の状態は変えない', () => {
        const game = finished();
        const before = snapshot(game);
        const view = createGameView(game, 0);
        expect(reviewMoves(view)).toHaveLength(7);
        expect(reviewView(view, 0).board.every(x => !x)).toBe(true);
        const three = reviewView(view, 3);
        expect(three.board.filter(Boolean)).toHaveLength(3);
        expect(three.lastMove.col).toBe(1);
        expect(three.winLine).toBe(null);
        expect(reviewView(view, 7)).toBe(view);
        expect(reviewView(view, null)).toBe(view);
        expect(snapshot(game)).toBe(before);
    });
});
