import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createReview, replayViews } from '../public/js/review-kit.js';
import { players } from './helpers.js';

// 画面（ui.js）が残すのと同じ項目と手数
const FIELDS = ['board', 'colors', 'players', 'current', 'turn', 'lastMove', 'sharedNext'];
const plyOf = (view) => view.colors.reduce((n, c) => n + c.placed, 0);
const pick = (view) => Object.fromEntries(FIELDS.map(field => [field, view[field]]));
const viewOf = (game) => {
    const view = createGameView(game, null);
    return { ...view, over: view.phase === 'end' };
};

describe('終局のあとの手順の見返し', () => {
    it('続きから終えた対局でも、記録からはじめの局面まで戻れる', () => {
        const game = new Game(players(2, true), { seed: 1, board: 'duo' });
        const states = [pick(viewOf(game))];   // 手数ごとの局面
        for (let i = 0; i < 500 && !game.isOver(); i++) {
            runCpuStep(game);
            states[plyOf(viewOf(game))] = pick(viewOf(game));
        }
        expect(game.isOver()).toBe(true);
        const over = viewOf(game);

        // 画面には、終局の局面だけが届いている
        const review = createReview({ fields: FIELDS, plyOf });
        review.record(over);
        const fill = () => replayViews(Game, game.persist(), viewOf);
        const total = plyOf(over);
        expect(review.status(over, true)).toMatchObject({ ply: total, total, canBack: true });
        for (let ply = total - 1; ply >= 0; ply--) {
            review.step(-1, fill);
            expect(pick(review.apply(over))).toEqual(states[ply]);
        }
        review.step(total, fill);
        expect(review.apply(over)).toBe(over);
    });
});
