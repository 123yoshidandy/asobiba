import { describe, it, expect } from 'vitest';
import Game, { DECK, JOKER, HAND_NAMES, deckFor, evaluate, isWild } from '../public/js/game.js';
import { PROFILES, suggest, strength } from '../public/js/cpu-player.js';
import { createRandom, shuffle } from '../public/js/random.js';
import { makeGame, players, playToEnd, TOTAL } from './helpers.js';

const ev = (text, wild) => evaluate(text.split(' '), wild);

// ワイルドを52枚のどれかに置き換えた全通りの中で、いちばん強い手の score（実装と別の数え方）
function bruteScore(hand, wild) {
    const naturals = hand.filter(c => !isWild(c, wild));
    let best = 0;
    const visit = (cards) => {
        if (cards.length === 5) {
            const same = cards.every(c => c[0] === cards[0][0]);
            if (same) {
                const rank = '23456789TJQKA'.indexOf(cards[0][0]) + 2;
                best = Math.max(best, 10 * 15 ** 5 + rank * 15 ** 4); // ファイブカード
                return;
            }
            const result = evaluate(cards);
            const duplicated = new Set(cards).size !== cards.length;
            // 同じ札が2枚ある手は、フラッシュにはできない
            if (duplicated && cards.every(c => c[1] === cards[0][1])) return;
            best = Math.max(best, result.score);
            return;
        }
        for (const card of DECK) visit([...cards, card]);
    };
    visit(naturals);
    return best;
}

describe('ワイルド', () => {
    it('なしのときは、2は普通の札', () => {
        expect(ev('2S 2H KD QC 9S').category).toBe(1);
        expect(evaluate('AS AH AD AC 2S'.split(' ')).category).toBe(7);
    });

    it.each([
        ['AS AH AD AC JK', 'joker', 10],
        ['2S 2H 2D 2C 7S', 'deuces', 10],
        ['2S KS QS JS TS', 'deuces', 9],
        ['JK 5H 6H 7H 8H', 'joker', 8],
        ['JK 9S 9H 9D 4C', 'joker', 7],
        ['JK 9S 9H 4D 4C', 'joker', 6],
        ['JK 2H 7H 9H KH', 'joker', 5],
        ['JK AS 2H 3D 4C', 'joker', 4],
        ['JK QS QH 4D 9C', 'joker', 3],
        ['JK QS 7H 4D 9C', 'joker', 1]
    ])('%s（%s）は %i 番の役', (hand, wild, category) => {
        expect(ev(hand, wild).category).toBe(category);
        expect(ev(hand, wild).name).toBe(HAND_NAMES[category]);
    });

    it.each(['joker', 'deuces'])('%s：置き換えの全通りで数えた強さと同じ', (wild) => {
        const random = createRandom(5);
        const deck = deckFor(wild);
        const wilds = deck.filter(c => isWild(c, wild));
        const naturals = deck.filter(c => !isWild(c, wild));
        const counts = wild === 'joker' ? [1] : [1, 2];
        for (const n of counts) {
            for (let i = 0; i < (n === 1 ? 300 : 15); i++) {
                // 同じ数字・同じスートに寄せた手も混ぜて、役ができる場合を多くする
                const pool = i % 3 === 0 ? naturals.filter(c => c[1] === 'S' || c[0] === 'A') : i % 3 === 1 ? naturals.filter(c => 'K9'.includes(c[0]) || c[1] === 'H') : naturals;
                const hand = [...wilds.slice(0, n), ...shuffle([...pool], random).slice(0, 5 - n)];
                expect(evaluate(hand, wild).score, hand.join(' ')).toBe(bruteScore(hand, wild));
            }
        }
    });

    it('強さは 0〜1 で、強い役ほど大きい', () => {
        for (const wild of ['joker', 'deuces']) {
            const five = strength(['AS', 'AH', 'AD', 'AC', wild === 'joker' ? JOKER : '2S'], wild);
            expect(five).toBeLessThanOrEqual(1);
            expect(five).toBeGreaterThan(strength(['KS', 'KH', '7D', '7C', '4S'], wild));
        }
    });

    it('山札の枚数と、項目のない古い保存・知らない値', () => {
        expect(deckFor('joker')).toHaveLength(53);
        expect(deckFor('deuces')).toHaveLength(52);
        expect(makeGame(1).options.wild).toBe('none');
        expect(makeGame(1, { wild: 'x' }).options.wild).toBe('none');
        const game = makeGame(1, { wild: 'joker' });
        expect(game.deck.length + game.players.reduce((s, p) => s + p.hand.length, 0)).toBe(53);
    });

    it.each(['none', 'joker', 'deuces'])('%s：どの強さ・人数でも、CPU だけで最後まで進み、記録から再現できる', (wild) => {
        const levels = Object.keys(PROFILES);
        for (let seed = 1; seed <= 6; seed++) {
            const count = 2 + seed % 4;
            const game = playToEnd(new Game(players(count), { seed, wild }), Array(count).fill(levels[seed % levels.length]));
            expect(game.isOver()).toBe(true);
            expect(game.players.reduce((sum, p) => sum + p.chips, 0)).toBe(TOTAL(count));
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).logs).toEqual(game.logs);
        }
    });

    it('ワイルドのある局面でも、ヒントは打てる手を返す', () => {
        const game = makeGame(3, { wild: 'deuces' });
        const command = suggest(game, game.turn);
        expect(game.applyCommand(game.turn, command)).toBe(true);
    });
});
