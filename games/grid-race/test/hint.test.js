import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';

describe('ヒント', () => {
    it('ヒントは打てる手で、番でない席には出さない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 4 });
        expect(game.applyCommand(0, suggest(game, 0))).toBe(true);
        expect(suggest(game, 0)).toBeNull();
    });

    it('ヒントの手だけでゴールする', () => {
        const game = new Game([{ name: 'a' }], { seed: 4 });
        while (!game.isOver()) expect(game.applyCommand(0, suggest(game, 0))).toBe(true);
        expect(game.cars[0].done).not.toBeNull();
    });
});
