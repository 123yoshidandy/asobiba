import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

describe('ビュー', () => {
    it('今の局面が何回目かを入れる', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }]);
        expect(createGameView(game, 0).repeat).toBe(1);
        game.repeats.set(game.hashes.at(-1), 2);
        expect(createGameView(game, 0).repeat).toBe(2);
    });
});
