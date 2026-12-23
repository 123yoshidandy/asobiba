import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createReview, replayViews } from '../public/js/review-kit.js';
import { newGame } from './helpers.js';

// 画面（ui.js）が残すのと同じ項目
const FIELDS = ['board', 'hands', 'lastMove', 'check', 'kings', 'current', 'ply'];

describe('終局のあとの手順の見返し', () => {
    it('続きから終えた対局でも、記録からはじめの局面まで戻れる', () => {
        const game = newGame([false, false]);
        const boards = [createGameView(game, null).board];
        for (let i = 0; i < 4; i++) {
            const [m] = createGameView(game, game.current).moves;
            expect(game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to, promote: m.promote })).toBe(true);
            boards.push(createGameView(game, null).board);
        }
        expect(game.applyCommand(game.current, { type: 'resign' })).toBe(true);
        const over = createGameView(game, null);

        // 画面には、終局の局面だけが届いている
        const review = createReview({ fields: FIELDS, plyOf: view => view.ply });
        review.record(over);
        const fill = () => replayViews(Game, game.persist(), g => createGameView(g, null));
        expect(review.status(over, true)).toMatchObject({ ply: 4, total: 4, canBack: true });
        for (let ply = 3; ply >= 0; ply--) {
            review.step(-1, fill);
            expect(review.apply(over).ply).toBe(ply);
            expect(review.apply(over).board).toEqual(boards[ply]);
        }
        review.step(4, fill);
        expect(review.apply(over)).toBe(over);
    });
});
