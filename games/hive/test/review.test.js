import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createReview, replayViews } from '../public/js/review-kit.js';

// 画面（ui.js）が残すのと同じ項目
const FIELDS = ['board', 'players', 'lastMoved', 'frozen', 'actions', 'events', 'current', 'ply'];

describe('終局のあとの手順の見返し', () => {
    it('続きから終えた対局でも、記録からはじめの局面まで戻れる', () => {
        const game = new Game([0, 1].map(i => ({ name: `P${i}`, isCPU: true, cpuLevel: 'easy' })), { seed: 3 });   // 種によっては2000手で終わらないので固定する
        const states = [createGameView(game, null).board];   // 手数ごとの局面
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            runCpuStep(game, game.current);
            states[createGameView(game, null).ply] = createGameView(game, null).board;
        }
        expect(game.isOver()).toBe(true);
        const over = createGameView(game, null);

        // 画面には、終局の局面だけが届いている
        const review = createReview({ fields: FIELDS });
        review.record(over);
        const fill = () => replayViews(Game, game.persist(), g => createGameView(g, null));
        expect(review.status(over, true)).toMatchObject({ ply: over.ply, total: over.ply, canBack: true });
        for (let ply = over.ply - 1; ply >= 0; ply--) {
            review.step(-1, fill);
            expect(review.apply(over).ply).toBe(ply);
            expect(review.apply(over).board).toEqual(states[ply]);
        }
        review.step(over.ply, fill);
        expect(review.apply(over)).toBe(over);
    });
});
