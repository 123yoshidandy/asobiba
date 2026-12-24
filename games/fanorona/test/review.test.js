import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createReview, replayViews } from '../public/js/review-kit.js';
import { players } from './helpers.js';

// 画面（ui.js）が残すのと同じ項目
const FIELDS = ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'pieces', 'chain'];
const pick = (view) => Object.fromEntries(FIELDS.map(field => [field, view[field]]));

describe('終局のあとの手順の見返し', () => {
    it('続きから終えた対局でも、記録からはじめの局面まで戻れる', () => {
        const game = new Game(players([true, true], 'easy'), {});
        const states = [pick(createGameView(game, null))];   // 手数ごとの局面
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
            runCpuStep(game);
            if (!game.chain || game.isOver()) states[game.ply] = pick(createGameView(game, null));
        }
        expect(game.isOver()).toBe(true);
        const over = createGameView(game, null);

        // 画面には、終局の局面だけが届いている
        const review = createReview({ fields: FIELDS });
        review.record(over);
        const fill = () => replayViews(Game, game.persist(), g => createGameView(g, null)).filter(v => !v.chain || v.over);
        expect(review.status(over, true)).toMatchObject({ ply: over.ply, total: over.ply, canBack: true });
        for (let ply = over.ply - 1; ply >= 0; ply--) {
            review.step(-1, fill);
            expect(pick(review.apply(over))).toEqual(states[ply]);
        }
        review.step(over.ply, fill);
        expect(review.apply(over)).toBe(over);
    });
});
