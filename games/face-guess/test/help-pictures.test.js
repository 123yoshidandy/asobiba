import { describe, it, expect } from 'vitest';
import { hasFeature, ATTRIBUTES } from '../public/js/faces.js';
import { EXAMPLES } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('質問の見本は、2人が残り2人が伏せる', () => {
        expect(EXAMPLES.faces.map(f => hasFeature(f, EXAMPLES.ask))).toEqual([true, false, true, false]);
    });
    it('服と帽子は、すべての種類を載せる', () => {
        expect(EXAMPLES.shirts).toEqual(ATTRIBUTES.shirt);
        expect(EXAMPLES.hats).toEqual([...new Set(ATTRIBUTES.hat)].filter(h => h !== 'none'));
    });
});
