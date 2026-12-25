import { describe, it, expect } from 'vitest';
import { EXAMPLES, stands } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('端の1本だけの段は倒れ、ほかは立つ', () => {
        expect(EXAMPLES.map(e => stands(e.tower))).toEqual([true, true, false]);
    });
});
