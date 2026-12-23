import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, attacksFrom, blockedReason } from '../public/js/game-view.js';
import { FU, sqOf } from '../public/js/rules.js';

describe('利きと、指せない理由', () => {
    const view = createGameView(new Game([{ name: 'a' }, { name: 'b' }]), 0);

    it('駒の利きは、走る駒なら最初の駒まで', () => {
        expect(attacksFrom(view.board, sqOf(7, 7))).toEqual([sqOf(7, 6)]);
        expect(attacksFrom(view.board, sqOf(5, 5))).toEqual([]);
    });

    it('同じ筋に歩があれば二歩。動きの外の升は、何も言わない', () => {
        const withHand = { ...view, moves: [] };
        expect(blockedReason(withHand, { drop: FU }, sqOf(7, 5))).toContain('二歩');
        expect(blockedReason(view, { from: sqOf(7, 7) }, sqOf(5, 5))).toBeNull();
    });
});
