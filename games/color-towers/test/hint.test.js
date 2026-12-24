import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import Game from '../public/js/game.js';

describe('CPU', () => {
    it('つよいは、ふつうに勝ち越す', () => {
        const r = runMatches({ games: 20, a: 'strong', b: 'normal' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('ヒントは合法手で、番でない席には出さない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }]);
        const command = suggest(game, 0);
        expect(game.legal()).toContainEqual(command);
        expect(suggest(game, 1)).toBeNull();
    });
});
