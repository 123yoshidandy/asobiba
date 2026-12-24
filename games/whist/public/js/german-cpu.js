/**
 * ジャーマンホイスト（2人）の CPU（DOM に依存しない。見るのは自分のビューだけ）
 * - 前半：表向きの札が欲しいかで、取りにいくか、安い札を捨てるかを決める
 * - 後半：出た札と表向きの札を覚えていれば、相手の手札はすべてわかる。「つよい」は最後まで読みきる
 */

import { DECK, SUITS, RANKS, suitOf, rankIndex, cardPower, cardValue } from './game.js';

const SOLVE_NODES = 400000;      // 読みきりの節の上限（超えたら基本の出し方にする）
const COST_WEIGHT = 0.45;        // 前半で、出す札の惜しさをどれだけ重く見るか

const lowest = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) < cardValue(a, trump) ? b : a));
const highest = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) > cardValue(a, trump) ? b : a));

// 場の札に勝てる札
function winnersOf(legal, trick, trump) {
    if (trick.length === 0) return [];
    const led = suitOf(trick[0].card);
    const top = cardPower(trick[0].card, trump, led);
    return legal.filter(c => cardPower(c, trump, led) > top);
}

// ふつう：切り札か J 以上の札が表向きなら取りにいく
export function basicDraw(view) {
    const { legal, trick, trump, upcard } = view;
    const want = suitOf(upcard) === trump || rankIndex(upcard) >= 9;
    if (trick.length === 0) {
        if (!want) return lowest(legal, trump);
        const off = legal.filter(c => suitOf(c) !== trump);
        return highest(off.length > 0 ? off : legal, trump);
    }
    const winners = winnersOf(legal, trick, trump);
    return want && winners.length > 0 ? lowest(winners, trump) : lowest(legal, trump);
}

// 見えていない札（山と、相手の手札のうち見ていない分）
export function unseenCards(view) {
    const seen = new Set([...view.hand, ...view.played, ...view.shown[0], ...view.shown[1], ...view.trick.map(t => t.card)]);
    if (view.upcard) seen.add(view.upcard);
    return DECK.filter(c => !seen.has(c));
}

// 後半で強さになる度合い（高い札と切り札ほど大きい）
const worth = (card, trump) => (rankIndex(card) / 12) ** 2 + (suitOf(card) === trump ? 0.6 + 0.4 * rankIndex(card) / 12 : 0);

// pool の中の k 枚を、count 枚引いて1枚も引かない確率
function noneOf(pool, k, count) {
    let p = 1;
    for (let i = 0; i < count; i++) p *= Math.max(0, pool - k - i) / Math.max(1, pool - i);
    return p;
}

// 先に card を出したとき、取れそうな度合い
function leadWinChance(card, view, unseen) {
    const { trump } = view;
    const other = 1 - view.you;
    const known = view.shown[other];
    const suit = suitOf(card);
    if (known.some(c => suitOf(c) === suit && rankIndex(c) > rankIndex(card))) return 0;
    const count = Math.max(0, view.players[other].count - known.length);
    const higher = unseen.filter(c => suitOf(c) === suit && rankIndex(c) > rankIndex(card)).length;
    let chance = noneOf(unseen.length, higher, count);
    if (suit !== trump) {
        // 相手がそのスートを持たず、切り札を持っていると取られる
        const hasSuit = known.some(c => suitOf(c) === suit);
        const voidChance = hasSuit ? 0 : noneOf(unseen.length, unseen.filter(c => suitOf(c) === suit).length, count);
        const trumps = unseen.filter(c => suitOf(c) === trump).length;
        const trumpChance = known.some(c => suitOf(c) === trump) ? 1 : 1 - noneOf(unseen.length, trumps, count);
        chance *= 1 - voidChance * trumpChance;
    }
    return chance;
}

// つよい：表向きの札と、引くことになる伏せた札の平均とを比べて、出す札の惜しさも差し引いて選ぶ
export function strongDraw(view) {
    const { legal, trick, trump, upcard } = view;
    const unseen = unseenCards(view);
    const mean = unseen.reduce((sum, c) => sum + worth(c, trump), 0) / Math.max(1, unseen.length);
    const gain = worth(upcard, trump) - mean;
    const winners = new Set(winnersOf(legal, trick, trump));
    const score = (card) => {
        const chance = trick.length > 0 ? (winners.has(card) ? 1 : 0) : leadWinChance(card, view, unseen);
        return (2 * chance - 1) * gain - COST_WEIGHT * worth(card, trump);
    };
    return legal.reduce((best, c) => (score(c) > score(best) + 1e-9 ? c : best));
}

// ---- 読みきり ----

// 手札を、スートごとの13ビットにする
function toMasks(cards) {
    const masks = [0, 0, 0, 0];
    cards.forEach(c => { masks[SUITS.indexOf(suitOf(c))] |= 1 << rankIndex(c); });
    return masks;
}

// mask の札のうち、試す価値のあるもの（間に残っている札がない並びは、同じ強さなので1枚だけ）
function distinct(mask, all) {
    const ranks = [];
    let previousMine = false;
    for (let r = RANKS.length - 1; r >= 0; r--) {
        const bit = 1 << r;
        if (!(all & bit)) continue;
        const mine = (mask & bit) !== 0;
        if (mine && !previousMine) ranks.push(r);
        previousMine = mine;
    }
    return ranks;
}

/**
 * 2人の手札がすべてわかっているときの読み。me が出す番で、trick は場の札（相手の1枚か、なし）
 * 返り値：出せる札ごとの「このあと自分が取れるトリック数」。節の上限を超えたら null
 */
export function solveCards({ mine, theirs, trump, trick, legal }, limit = SOLVE_NODES) {
    const t = SUITS.indexOf(trump);
    const memo = new Map();
    let nodes = 0;
    const size = (masks) => masks.reduce((n, m) => { let x = m; while (x) { x &= x - 1; n++; } return n; }, 0);

    // 後手が (suit, rank) に応じる札。[suit, rank]
    const replies = (hand, other, suit, rank) => {
        const suits = hand[suit] ? [suit] : [0, 1, 2, 3].filter(s => hand[s]);
        const list = [];
        suits.forEach(s => distinct(hand[s], hand[s] | other[s] | (s === suit ? 1 << rank : 0)).forEach(r => list.push([s, r])));
        return list;
    };
    const beats = (s, r, suit, rank) => (s === suit ? r > rank : s === t);
    const without = (masks, s, r) => { const next = masks.slice(); next[s] &= ~(1 << r); return next; };

    // 先手（lead）が残り n トリックで取れる数。alpha・beta はその値の範囲
    function value(lead, follow, n, alpha, beta) {
        if (n === 0) return 0;
        const key = `${lead.join()},${follow.join()}`;
        let [low, high] = memo.get(key) ?? [0, n];
        if (low >= beta || low === high) return low;
        if (high <= alpha) return high;
        if (++nodes > limit) throw new Error('limit');
        const a = Math.max(alpha, low);
        const b = Math.min(beta, high);
        let best = -1;
        for (let suit = 0; suit < 4 && best < b; suit++) {
            const ranks = distinct(lead[suit], lead[suit] | follow[suit]);
            for (const rank of ranks) {
                const got = respond(without(lead, suit, rank), follow, suit, rank, n, Math.max(a, best), b);
                if (got > best) best = got;
                if (best >= b) break;
            }
        }
        if (best <= a) high = Math.min(high, best);
        else if (best >= b) low = Math.max(low, best);
        else low = high = best;
        memo.set(key, [low, high]);
        return best;
    }

    // 先手が (suit, rank) を出したあと。先手が取れる数（このトリックを含む）
    function respond(lead, follow, suit, rank, n, alpha, beta) {
        let worst = n + 1;
        for (const [s, r] of replies(follow, lead, suit, rank)) {
            const rest = without(follow, s, r);
            const bound = Math.min(beta, worst);
            const got = beats(s, r, suit, rank)
                ? n - 1 - value(rest, lead, n - 1, n - 1 - bound, n - 1 - alpha)
                : 1 + value(lead, rest, n - 1, alpha - 1, bound - 1);
            if (got < worst) worst = got;
            if (worst <= alpha) break;
        }
        return worst;
    }

    const my = toMasks(mine);
    const their = toMasks(theirs);
    const n = size(my);
    try {
        return legal.map(card => {
            const suit = SUITS.indexOf(suitOf(card));
            const rank = rankIndex(card);
            const rest = without(my, suit, rank);
            if (trick.length === 0) return respond(rest, their, suit, rank, n, -1, n + 1);
            const ledSuit = SUITS.indexOf(suitOf(trick[0].card));
            return beats(suit, rank, ledSuit, rankIndex(trick[0].card))
                ? 1 + value(rest, their, n - 1, -1, n)
                : n - 1 - value(their, rest, n - 1, -1, n);
        });
    } catch (error) {
        if (error.message !== 'limit') throw error;
        return null;
    }
}

// 後半の「つよい」：相手の手札は、出ていない札の残りすべて。読みきれなければ null
export function solvePlay(view) {
    const { legal, trick, trump } = view;
    const theirs = [...view.shown[1 - view.you], ...unseenCards(view)];
    const values = solveCards({ mine: view.hand, theirs, trump, trick, legal });
    if (!values) return null;
    let best = 0;
    legal.forEach((card, i) => {
        if (values[i] > values[best] || (values[i] === values[best] && cardValue(card, trump) < cardValue(legal[best], trump))) best = i;
    });
    return legal[best];
}
