import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createReview, replayViews } from '../public/js/review-kit.js';

// 画面（ui.js）が残すのと同じ項目
const FIELDS = ['height', 'dome', 'supply', 'players', 'turn', 'athena', 'steps', 'phase', 'events', 'current', 'ply'];

describe('終局のあとの手順の見返し', () => {
    it('続きから終えた対局でも、記録からはじめの局面まで戻れる', () => {
        const game = new Game([0, 1].map(i => ({ name: `P${i}`, isCPU: true, cpuLevel: 'easy' })), {});
        const states = [createGameView(game, null).height];   // 手数ごとの局面
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            runCpuStep(game);
            states[createGameView(game, null).ply] = createGameView(game, null).height;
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
            if (states[ply]) expect(review.apply(over).height).toEqual(states[ply]);   // CPU は1番分をまとめて進めるので、区切りの局面だけ比べる
        }
        review.step(over.ply, fill);
        expect(review.apply(over)).toBe(over);
    });
});
