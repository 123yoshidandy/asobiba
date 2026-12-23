import { describe, it, expect } from 'vitest';
import { createKingdom, placeBlockReason, DOMINOES } from '../public/js/game.js';

describe('置けない理由', () => {
    it('空き・5×5・地形の順に理由を返す', () => {
        const grid = createKingdom();
        const domino = DOMINOES[1];
        expect(placeBlockReason(grid, domino, 0, 0)).toBe('2マス分の空きがありません');
        expect(placeBlockReason(grid, domino, 9, 0)).toBe('5×5 に収まりません');
        expect(placeBlockReason(grid, domino, 2, 0)).toBe('城か同じ地形に接する場所に置けます');
    });
});
