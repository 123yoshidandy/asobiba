import { describe, it, expect } from 'vitest';
import { helpHtml as hanoi } from '../../../games/tower-of-hanoi/public/js/help.js';
import { helpHtml as sliding } from '../../../games/sliding-puzzle/public/js/help.js';

describe('遊び方の、解き直しの記録の文', () => {
    it('解き直しも追加の記録欄に数える種類は、欄の名前を出す', () => {
        expect(hanoi()).toContain('解き直したときは、最短の記録には数えませんが、手数の自己ベストには数えます');
        expect(hanoi()).not.toContain('解き直したときも、記録には数えません');
    });

    it('解き直しがあるほかの種類は、記録に数えないと書く', () => {
        expect(sliding()).toContain('結果の「同じ問題をもう一度」で解き直したときも、記録には数えません。');
    });
});
