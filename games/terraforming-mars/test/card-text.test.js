import { describe, it, expect } from 'vitest';
import { vpText } from '../public/js/art.js';
import { cardOf } from '../public/js/cards.js';

describe('カードの点の表示', () => {
    it('資源の数で点になるカードは、そのことを出す', () => {
        expect(vpText(cardOf('birds'))).toBe('このカードの動物1つにつき1点');
        expect(vpText(cardOf('ants'))).toBe('このカードの微生物2つにつき1点');
        expect(vpText(cardOf('searchForLife'))).toBe('このカードに科学があれば3点');
    });
});
