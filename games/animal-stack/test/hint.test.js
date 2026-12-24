import { describe, expect, it } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { applyCommand, createGame, settle } from '../public/js/game.js';

describe('ヒント', () => {
    it('おすすめの置き方は、落ちない。局面は変えない', () => {
        const game = createGame({ seed: 8 });
        const move = suggest(game);
        expect(game.bodies).toHaveLength(0);
        expect(applyCommand(game, move)).toBe(true);
        settle(game);
        expect(game.over).toBeNull();
    });
});
