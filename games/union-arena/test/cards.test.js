import { describe, it, expect } from 'vitest';
import { CARDS, DECKS } from '../public/js/cards/index.js';

const countOf = (cards) => cards.reduce((map, id) => map.set(id, (map.get(id) ?? 0) + 1), new Map());

describe('カードの表とデッキ', () => {
    for (const deck of DECKS) {
        it(`${deck.name}：50枚・18種で、同じ番号は4枚まで、作品は1つだけ`, () => {
            const counts = countOf(deck.cards);
            expect(deck.cards).toHaveLength(50);
            expect(counts.size).toBe(18);
            expect(Math.max(...counts.values())).toBeLessThanOrEqual(4);
            expect(new Set(deck.cards.map(id => CARDS[id].work)).size).toBe(1);
        });
        it(`${deck.name}：スペシャル・ファイナルのトリガーは、種類ごとに4枚まで`, () => {
            for (const trigger of ['special', 'final']) {
                expect(deck.cards.filter(id => CARDS[id].trigger === trigger).length).toBeLessThanOrEqual(4);
            }
        });
    }
    it('表の札は、どれもデッキに入っている', () => {
        expect(new Set(DECKS.flatMap(deck => deck.cards)).size).toBe(Object.keys(CARDS).length);
    });
    it('絵は公式サイトへのリンクで、番号と合っている', () => {
        for (const [id, card] of Object.entries(CARDS)) {
            expect(card.img).toBe(`https://www.unionarena-tcg.com/jp/images/cardlist/card/${id.replace('/', '_')}.png?v9`);
        }
    });
});
