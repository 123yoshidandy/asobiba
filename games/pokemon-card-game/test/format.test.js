import { describe, it, expect } from 'vitest';
import { CARDS, UNIMPLEMENTED_RULES } from '../public/js/card-data.js';
import { CARD_POOL, cardPool, cardOrder, deckProblem } from '../public/js/deck-builder.js';
import { createDeckStore } from '../public/js/deck-store.js';
import { validateDeck } from '../public/js/deck-rules.js';
import { EXTRA_MARKS, STANDARD_MARKS, isLegalIn, normalizeFormat } from '../public/js/regulation.js';
import { expandDeck } from '../public/js/decks.js';
import { TEST_DECKS } from './test-decks.js';

function memoryStorage(initial = {}) {
    const data = { ...initial };
    return { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; }, data };
}

const extraOnly = () => Object.values(CARDS).filter(card => card.supported && EXTRA_MARKS.includes(card.regulation));

describe('フォーマット（スタンダード・エクストラ）', () => {
    it('知らない値や指定のないものは、スタンダードとして扱う', () => {
        expect(normalizeFormat(undefined)).toBe('standard');
        expect(normalizeFormat('extra')).toBe('extra');
        expect(normalizeFormat('expanded')).toBe('standard');
    });

    it('エクストラの一覧は、スタンダードの一覧に E〜G の動くカードを足したもの', () => {
        const extra = cardPool('extra');
        expect(cardPool()).toBe(CARD_POOL);
        CARD_POOL.forEach(id => expect(extra).toContain(id));
        expect(CARD_POOL.every(id => STANDARD_MARKS.includes(CARDS[id].regulation) || CARDS[id].basic)).toBe(true);
        expect(extra.length).toBeGreaterThan(CARD_POOL.length);
        expect(extra.filter(id => EXTRA_MARKS.includes(CARDS[id].regulation)).length).toBe(extraOnly().length);
        expect(extra.every(id => CARDS[id].supported && isLegalIn(CARDS[id], 'extra'))).toBe(true);
        // 手札の並びなどに使う順番は、エクストラのカードにもある
        extra.forEach(id => expect(cardOrder(id)).toBeLessThan(99999));
    });

    it('エクストラのカードの入ったデッキは、エクストラのデッキだけが通す', () => {
        const old = extraOnly().find(card => card.kind === 'pokemon' && card.stage === 0);
        const cards = [...expandDeck(TEST_DECKS[0]).slice(0, 59), old.id];
        expect(validateDeck(cards)).toContain('スタンダードで使えない');
        expect(validateDeck(cards, 'extra')).toBeNull();
        expect(deckProblem({ cards: countOf(cards) })).toContain('スタンダードで使えない');
        expect(deckProblem({ cards: countOf(cards), format: 'extra' })).toBeNull();
    });

    it('デッキのフォーマットは保存され、前の版のデッキ（format なし）はスタンダードのまま読める', () => {
        const old = JSON.stringify([{ id: 'custom-old', name: '前の版', cards: { 'basic-fire-energy': 3 } }]);
        const storage = memoryStorage({ 'pokemon-card-game:decks': old });
        const store = createDeckStore(storage);
        expect(store.find('custom-old').format).toBeUndefined();

        const deck = store.create();
        expect(deck.format).toBeUndefined();
        store.save({ ...deck, format: 'extra' });
        expect(createDeckStore(storage).find(deck.id).format).toBe('extra');
        expect(createDeckStore(storage).create(store.find(deck.id)).format).toBe('extra'); // コピーも引き継ぐ
        store.save({ ...store.find(deck.id), format: 'bogus' });
        expect(createDeckStore(storage).find(deck.id).format).toBeUndefined();
    });

    it('V-UNION は、ルールが入るまでデッキに入れられない（V・VMAX・VSTAR・かがやくは test/v-rules.test.js）', () => {
        expect([...UNIMPLEMENTED_RULES].sort()).toEqual(['vunion']);
        Object.values(CARDS).filter(card => UNIMPLEMENTED_RULES.has(card.rule)).forEach(card => {
            expect(card.supported, card.name).toBe(false);
            expect(CARD_POOL).not.toContain(card.id);
            expect(cardPool('extra')).not.toContain(card.id);
        });
    });
});

function countOf(cards) {
    const counts = {};
    cards.forEach(id => { counts[id] = (counts[id] ?? 0) + 1; });
    return counts;
}
