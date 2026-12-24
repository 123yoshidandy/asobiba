import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

describe('おすすめ', () => {
    it('打てる操作だけを返す', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 9 });
        expect(game.applyCommand(0, { ...suggest(game, 0), t: 0 })).toBe(true);
        expect(suggest(game, 0)).toBeNull();
    });
});
