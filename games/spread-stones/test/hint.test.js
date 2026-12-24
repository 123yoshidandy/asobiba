import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';

describe('ヒント', () => {
    it('ヒントは合法手で、番でない席には出さない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }]);
        expect(game.legal()).toContainEqual(suggest(game, 0));
        expect(suggest(game, 1)).toBeNull();
    });

    it('ヒントの手だけで最後まで進む', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { board: 'cross' });
        while (!game.isOver() && game.ply < 250) expect(game.applyCommand(game.current, suggest(game, game.current))).toBe(true);
        expect(game.isOver()).toBe(true);
    });
});
