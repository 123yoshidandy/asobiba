import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

describe('ヒント（おすすめの手）', () => {
    it('番の人にだけ出し、状態を変えない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 });
        const before = JSON.stringify([game.persist(), game.pieces]);
        expect(suggest(game, 0).type).toBe('drag');
        expect(suggest(game, 1)).toBeNull();
        expect(JSON.stringify([game.persist(), game.pieces])).toBe(before);
    });
});
