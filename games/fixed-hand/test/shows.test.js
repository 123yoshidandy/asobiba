import { describe, it, expect } from 'vitest';
import { PAIRS, showsOf, comboOfCards, beats, topOf } from '../public/js/cards.js';
import { createRandom } from '../public/js/random.js';

// 切り出して1組ずつ調べた結果（showsOf は、切り出さずに同じ結果を返す）
function bySlicing(hand, table) {
    const on = table.length ? comboOfCards(table) : null;
    const list = [];
    for (let start = 0; start < hand.length; start++) {
        for (let end = start + 1; end <= hand.length; end++) {
            const combo = comboOfCards(hand.slice(start, end));
            if (!combo) break;
            if (beats(combo, on)) list.push({ start, count: end - start });
        }
    }
    return list;
}

describe('出せる組の一覧', () => {
    it('どんな手札と場でも、1組ずつ調べた結果と同じ', () => {
        const random = createRandom(1);
        const card = () => Math.floor(random() * PAIRS.length * 2);
        for (let i = 0; i < 3000; i++) {
            const hand = Array.from({ length: Math.floor(random() * 16) }, card);
            if (i % 2) hand.sort((a, b) => topOf(a) - topOf(b));
            const table = Array.from({ length: Math.floor(random() * 4) }, () => (i % 3 ? card() : 4));
            expect(showsOf(hand, table)).toEqual(bySlicing(hand, table));
        }
    });
});
