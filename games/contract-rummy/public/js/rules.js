/**
 * 札・組・課題の決まり（DOM に依存しない）
 *
 * 札は「数字＋マーク＋組番号」の3文字（'AS0'・'TD1'）。ジョーカーは 'X0' から。
 * 組は { type: 'set' | 'run', cards, rank（set） | suit・low（run） }。run の cards は数の小さい順で、値は 1〜14（A は 1 か 14）。
 * どの組も、ジョーカーは本物の札の枚数まで。
 */

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = 'A23456789TJQK';
// 回ごとの課題 [3枚組の数, 4枚続きの数]
export const CONTRACTS = [[2, 0], [1, 1], [0, 2], [3, 0], [2, 1], [1, 2], [0, 3]];
export const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const isJoker = (card) => card[0] === 'X';
export const suitOf = (card) => (isJoker(card) ? null : card[1]);
export const rankOf = (card) => (isJoker(card) ? 0 : RANK_CHARS.indexOf(card[0]) + 1);
export const rankLabel = (card) => (isJoker(card) ? '★' : card[0] === 'T' ? '10' : card[0]);
export const rankName = (rank) => (rank === 10 ? '10' : RANK_CHARS[(rank - 1) % 13]);
export const cardText = (card) => (isJoker(card) ? 'ジョーカー' : `${SUIT_MARKS[card[1]]}${rankLabel(card)}`);
export const jokerCount = (players) => (players >= 4 ? 3 : 2);
export const handSize = (round) => (round <= 3 ? 10 : 12);

export function makeDeck(players) {
    const deck = [];
    for (const d of [0, 1]) for (const s of SUITS) for (const r of RANK_CHARS) deck.push(`${r}${s}${d}`);
    for (let i = 0; i < jokerCount(players); i++) deck.push(`X${i}`);
    return deck;
}

export function cardPoints(card) {
    if (isJoker(card) || card[0] === 'A') return 15;
    return Math.min(rankOf(card), 10);
}
export const handPoints = (cards) => cards.reduce((sum, c) => sum + cardPoints(c), 0);

export function sortCards(cards, mode = 'suit') {
    const suit = (c) => (isJoker(c) ? 9 : SUITS.indexOf(c[1]));
    const rank = (c) => (isJoker(c) ? 99 : rankOf(c));
    return [...cards].sort((a, b) => (mode === 'rank' ? rank(a) - rank(b) || suit(a) - suit(b) : suit(a) - suit(b) || rank(a) - rank(b)) || (a < b ? -1 : 1));
}

export const contractText = (round) => {
    const [sets, runs] = CONTRACTS[round - 1];
    const parts = [];
    if (sets) parts.push(`3枚組×${sets}`);
    if (runs) parts.push(`${round === 7 ? '続き（4枚以上）' : '4枚続き'}×${runs}`);
    return parts.join('＋');
};

// ---- 組 ----

export function setShape(cards) {
    if (cards.length < 3) return null;
    const naturals = cards.filter(c => !isJoker(c));
    if (naturals.length * 2 < cards.length || naturals.some(c => rankOf(c) !== rankOf(naturals[0]))) return null;
    return { type: 'set', rank: rankOf(naturals[0]), cards: [...sortCards(naturals), ...cards.filter(isJoker)] };
}

// ジョーカーの置き方で変わる、続きの組の形すべて（ふつうに使う形が先）
export function runShapes(cards) {
    const len = cards.length;
    if (len < 4 || len > 13) return [];
    const naturals = cards.filter(c => !isJoker(c));
    const jokers = cards.filter(isJoker);
    if (jokers.length > naturals.length || naturals.some(c => c[1] !== naturals[0][1])) return [];
    const shapes = [];
    // A を下（1）で使う場合と、上（14）で使う場合を試す
    for (const aceHigh of [false, true]) {
        const byValue = new Map();
        let ok = true;
        for (const card of naturals) {
            const value = card[0] === 'A' && aceHigh ? 14 : rankOf(card);
            if (byValue.has(value)) ok = false;
            byValue.set(value, card);
        }
        if (!ok) continue;
        const min = Math.min(...byValue.keys());
        const max = Math.max(...byValue.keys());
        // 余ったジョーカーは、まず上に伸ばし、次に下に伸ばす
        const top = Math.min(aceHigh ? 14 : 13, min + len - 1);
        for (let low = top - len + 1; low >= Math.max(1, max - len + 1); low--) {
            if (low > min || low + len - 1 < max || shapes.some(s => s.low === low)) continue;
            const spare = [...jokers];
            shapes.push({ type: 'run', suit: naturals[0][1], low, cards: Array.from({ length: len }, (_, i) => byValue.get(low + i) ?? spare.shift()) });
        }
    }
    return shapes;
}

export const runShape = (cards) => runShapes(cards)[0] ?? null;

export const meldShape = (cards) => setShape(cards) ?? runShape(cards);

export function meldText(meld) {
    if (meld.type === 'set') return `${rankName(meld.rank)}の組`;
    return `${SUIT_MARKS[meld.suit]}${rankName(meld.low)}〜${rankName(meld.low + meld.cards.length - 1)}`;
}

// 足せる向き（set は ['set']、run は 'low'・'high'）
export function layoffEnds(meld, card) {
    const jokers = meld.cards.filter(isJoker).length;
    if (isJoker(card) && jokers + 1 > meld.cards.length - jokers) return [];
    if (meld.type === 'set') return isJoker(card) || rankOf(card) === meld.rank ? ['set'] : [];
    if (meld.cards.length >= 13) return [];
    if (!isJoker(card) && card[1] !== meld.suit) return [];
    const high = meld.low + meld.cards.length - 1;
    const ends = [];
    const fits = (value) => isJoker(card) || (value === 14 ? card[0] === 'A' : rankOf(card) === value);
    if (meld.low > 1 && fits(meld.low - 1)) ends.push('low');
    if (high < 14 && fits(high + 1)) ends.push('high');
    return ends;
}

export function layoffInto(meld, card, end) {
    const ends = layoffEnds(meld, card);
    const side = ends.includes(end) ? end : ends.includes('high') ? 'high' : ends[0];
    if (!side) return null;
    if (side === 'low') return { ...meld, low: meld.low - 1, cards: [card, ...meld.cards] };
    return { ...meld, cards: [...meld.cards, card] };
}

// run のジョーカーのうち、この札と取り替えられる場所（なければ -1）
export function swapIndex(meld, card) {
    if (meld.type !== 'run' || isJoker(card) || card[1] !== meld.suit) return -1;
    return meld.cards.findIndex((c, i) => {
        const value = meld.low + i;
        return isJoker(c) && (value === 14 ? card[0] === 'A' : rankOf(card) === value);
    });
}

// 取り替えたジョーカーを置ける所（場の順に、最初の組）
export function swapPlan(table, meldId, card) {
    const meld = table.find(m => m.id === meldId);
    const index = meld ? swapIndex(meld, card) : -1;
    if (index < 0) return null;
    const joker = meld.cards[index];
    const replaced = { ...meld, cards: meld.cards.map((c, i) => (i === index ? card : c)) };
    for (const other of table) {
        const target = other.id === meldId ? replaced : other;
        const next = layoffInto(target, joker);
        if (next) return { joker, replaced, to: next };
    }
    return null;
}

export const contiguous = (a, b) => a.type === 'run' && b.type === 'run' && a.suit === b.suit
    && (a.low + a.cards.length === b.low || b.low + b.cards.length === a.low);
