import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';
import { actionKey } from '../public/js/rules.js';

const newGame = (n, seed, size) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: false })), { seed, size });

describe('ヒント（おすすめの線）', () => {
    it.each([[2, 1, 3], [3, 2, 4], [4, 3, 5]])('%i人・シード %i・%i×%i：おすすめの線は引ける線で、それだけを打っても終わる', (n, seed, size) => {
        const game = newGame(n, seed, size);
        while (!game.isOver()) {
            const seat = game.current;
            const before = JSON.stringify(game.persist());
            const command = suggest(game, seat);
            expect(JSON.stringify(game.persist())).toBe(before); // 求めるだけでは状態を変えない
            expect(game.legalActions().map(actionKey)).toContain(actionKey(command));
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
    });

    it('手番でない人・終わったあとには出さない', () => {
        const game = newGame(2, 3, 3);
        expect(suggest(game, 1 - game.current)).toBe(null);
        while (!game.isOver()) game.applyCommand(game.current, suggest(game, game.current));
        expect(suggest(game, 0)).toBe(null);
    });

    it('CPU の強さには関係しない（同じ局面なら同じおすすめ）', () => {
        const a = newGame(2, 8, 4);
        const b = newGame(2, 8, 4);
        for (let i = 0; i < 6; i++) {
            const c = suggest(a, a.current);
            a.applyCommand(a.current, c);
            b.applyCommand(b.current, c);
        }
        expect(suggest(a, a.current)).toEqual(suggest(b, b.current));
    });
});
