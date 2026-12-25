import { describe, it, expect } from 'vitest';
import { shaded, incomeOf, cellAt } from '../public/js/board.js';
import { EXAMPLE, exampleTrees } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('見本の影と光は、盤の決まりのとおり', () => {
        const trees = exampleTrees();
        const dark = shaded(trees, EXAMPLE.sun);
        expect([...dark].sort((a, b) => a - b)).toEqual([cellAt(-2, 0), cellAt(1, 0)]);
        expect(incomeOf(trees, EXAMPLE.sun, 2)).toEqual([2, 3]);
    });
});
