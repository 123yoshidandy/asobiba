import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createReview, replayViews } from '../public/js/review-kit.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('見返し', () => {
    it('終局のあとに、番ごとの盤とダイスを戻して見られる。対局は変わらない', () => {
        const game = new Game(players, { seed: 5, matchLength: 1, clock: { main: 600000 } });
        for (let i = 0; i < 2000 && !game.isOver(); i++) runCpuStep(game);
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        const over = createGameView(game, 0);
        const review = createReview({ fields: ['lastTurn', 'board', 'dice', 'turn', 'cube', 'gameNo', 'turnNo'], plyOf: v => v.turnNo });
        review.record(over);
        const fill = () => replayViews(Game, game.persist(), g => createGameView(g, null));
        review.step(-1, fill);
        const shown = review.apply(over);
        expect(shown.turnNo).toBeLessThan(over.turnNo);
        expect(shown.lastTurn.dice).toHaveLength(2);
        expect(shown.lastTurn.board).toHaveLength(2);
        review.step(-over.turnNo, fill);
        expect(review.apply(over).turnNo).toBe(0);
        review.step(over.turnNo, fill);
        expect(review.apply(over)).toBe(over);
        expect(game.persist()).toEqual(saved);
    });

    it('時間切れの対局も、はじめから見返せる', () => {
        const game = new Game(players, { seed: 5, matchLength: 3, clock: { main: 600000 } });
        for (let i = 0; i < 6; i++) runCpuStep(game);
        expect(game.timeout(game.clockSeat(), 600000)).toBe(true);
        const views = replayViews(Game, game.persist(), g => createGameView(g, null));
        expect(views.at(-1).over).toBe(true);
        expect(views.at(-1).turnNo).toBe(game.turnCount);
    });
});
