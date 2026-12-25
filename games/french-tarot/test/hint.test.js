import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

describe('ヒント', () => {
    it('人の番では、そのまま打てる手が出る', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }], { seed: 4 });
        for (let i = 0; !game.isOver() && i < 120; i++) {
            const command = suggest(game, game.turn);
            expect(game.applyCommand(game.turn, command)).toBe(true);
        }
    }, 60000);

    it('番でなければ出ない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }], { seed: 4 });
        expect(suggest(game, (game.turn + 1) % 4)).toBeNull();
    });
});
