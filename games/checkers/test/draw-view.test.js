import { describe, it, expect } from 'vitest';
import { newGame } from './helpers.js';
import { createGameView } from '../public/js/game-view.js';
import { QUIET_LIMIT } from '../public/js/game.js';

describe('引き分けの予告に使うビューの項目', () => {
    it('始めは残りが上限で、今の局面は1回目', () => {
        const view = createGameView(newGame(), 0);
        expect(view.quietLeft).toBe(QUIET_LIMIT);
        expect(view.repeats).toBe(1);
    });
});
