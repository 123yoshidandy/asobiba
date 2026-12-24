import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

describe('ヒント（おすすめの手）', () => {
    it('打てる操作を返し、状態を変えない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 });
        const before = JSON.stringify(game.persist());
        const command = suggest(game, 0);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(game.applyCommand(0, command)).toBe(true);
    });
});
