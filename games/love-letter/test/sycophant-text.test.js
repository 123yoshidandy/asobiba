import { describe, it, expect } from 'vitest';
import { cardText, SYCOPHANT } from '../public/js/cards.js';

describe('取り巻きの説明', () => {
    it('指定が効くのは次の1枚だけだとわかる', () => {
        expect(cardText(SYCOPHANT, true)).toContain('次に出されるカードが人を選ぶものなら');
    });
});
