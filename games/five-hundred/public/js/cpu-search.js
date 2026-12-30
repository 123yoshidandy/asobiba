/**
 * CPU の読みの部品：手札の見積もり・基本の出し方・見えない札の配り直しと最後までの試し
 * どれも、その席から見える情報だけを受け取る
 */

import {
    PLAYERS, HAND_SIZE, JOKER, SUITS, DECK,
    teamOf, partnerOf, rankIndex, effSuit, cardPower, ledSuit, winningPlay, legalCards, jokerLeadSuits, sortCards, handScore
} from './rules.js';

export const contextOf = (contract, jokerSuit, ledSuits) => ({
    trump: contract.kind === 'tricks' && contract.suit !== 'N' ? contract.suit : null,
    jokerSuit: jokerSuit ?? null,
    misere: contract.kind !== 'tricks',
    ledSuits
});

const bySuit = (hand, ctx) => {
    const groups = {};
    for (const card of hand) (groups[effSuit(card, ctx)] ??= []).push(card);
    return groups;
};

// そのスートの中で、下から数えた高さ（0 がいちばん低い札）
const height = (card) => rankIndex(card) - (card[1] === 'S' || card[1] === 'C' ? 1 : 0);

// ---- 手札の見積もり ----

// strain を切り札にしたときに、組で取れそうなトリックの数
export function estimateTricks(hand, strain) {
    const trump = strain === 'N' ? null : strain;
    const ctx = { trump, jokerSuit: null };
    let points = 0;
    if (hand.includes(JOKER)) points += 1;
    const groups = bySuit(hand.filter(c => c !== JOKER), ctx);
    for (const [suit, cards] of Object.entries(groups)) {
        const ranks = new Set(cards.map(c => c[0]));
        if (suit === trump) {
            const honors = cards.reduce((sum, c) => sum + ({ J: 0.9, A: 0.8, K: 0.65, Q: 0.45 }[c[0]] ?? 0.15), 0);
            points += honors + Math.max(0, cards.length - 3) * 0.7;
        } else {
            if (ranks.has('A')) points += 0.95;
            if (ranks.has('K') && cards.length >= 2) points += ranks.has('A') ? 0.75 : 0.45;
            if (ranks.has('Q') && cards.length >= 3 && ranks.has('A')) points += 0.35;
            if (!trump) points += Math.max(0, cards.length - 3) * (ranks.has('A') ? 0.7 : 0.3);
        }
    }
    if (trump) {
        const length = groups[trump]?.length ?? 0;
        const short = SUITS.filter(s => s !== trump).reduce((sum, s) => sum + Math.max(0, 2 - (groups[s]?.length ?? 0)), 0);
        points += Math.min(short, Math.max(0, length - 3)) * 0.45;
    }
    // 味方と場の3枚の分
    return points + (trump ? 2.4 : 2);
}

// ミゼールで危ない札の数（下から順に、間が空きすぎている札）
export function misereDanger(hand) {
    const ctx = { trump: null, jokerSuit: null };
    let danger = hand.includes(JOKER) ? 1 : 0;
    for (const cards of Object.values(bySuit(hand.filter(c => c !== JOKER), ctx))) {
        cards.map(height).sort((a, b) => a - b).forEach((h, i) => { if (h > 2 * i + 2) danger++; });
    }
    return danger;
}

// 捨てる3枚と、ジョーカーの指定
export function chooseDiscard(hand, contract) {
    const ctx = contextOf(contract, null, []);
    const groups = bySuit(hand.filter(c => c !== JOKER), ctx);
    const keep = (card) => {
        if (card === JOKER) return ctx.misere ? -50 : 1000;
        const suit = effSuit(card, ctx);
        const cards = groups[suit];
        if (ctx.misere) {
            // 高い札、枚数の少ないスートの高い札から捨てる
            return -(height(card) * 3 - Math.min(cards.length, 4));
        }
        if (suit === ctx.trump) return 500 + cardPower(card, ctx, suit);
        if (card[0] === 'A') return 200;
        if (card[0] === 'K' && cards.length >= 2) return 100;
        // 切り札があるときは、短いスートから捨てて空きを作る。ないときは、長いスートを残す
        return rankIndex(card) + (ctx.trump ? cards.length * 6 : cards.length * 12);
    };
    const cards = [...hand].sort((a, b) => keep(a) - keep(b)).slice(0, 3);
    let jokerSuit = null;
    if (ctx.misere && hand.includes(JOKER) && !cards.includes(JOKER)) {
        const rest = hand.filter(c => c !== JOKER && !cards.includes(c));
        jokerSuit = [...SUITS].sort((a, b) => rest.filter(c => c[1] === b).length - rest.filter(c => c[1] === a).length)[0];
    }
    return { cards, jokerSuit };
}

// ---- 基本の出し方 ----

const lowest = (cards, ctx, led) => cards.reduce((a, b) => (strength(b, ctx, led) < strength(a, ctx, led) ? b : a));
const highest = (cards, ctx, led) => cards.reduce((a, b) => (strength(b, ctx, led) > strength(a, ctx, led) ? b : a));
// 出し惜しみの順：切り札は高く見る
function strength(card, ctx, led) {
    if (card === JOKER) return 300;
    const suit = effSuit(card, ctx);
    if (suit === ctx.trump) return cardPower(card, ctx, suit);
    return rankIndex(card) + (suit === led ? 0.5 : 0);
}

// まだ見ていない札の中に、card より強い同じスートの札がないか
function isMaster(card, ctx, unseen) {
    const suit = effSuit(card, ctx);
    return !unseen.some(c => effSuit(c, ctx) === suit && cardPower(c, ctx, suit) > cardPower(card, ctx, suit));
}

/*
 * 1枚選ぶ。info: { seat, hand, trick, ctx, contract, unseen（自分の手札にも出た札にもない札） }
 * 戻り値: { card, suit }
 */
export function basicPlay({ seat, hand, trick, ctx, contract, unseen }) {
    const legal = legalCards(hand, trick, ctx);
    const declarer = contract.seat;
    let card;
    if (trick.length === 0) card = lead(seat, legal, ctx, contract, unseen);
    else {
        const led = ledSuit(trick, ctx);
        const best = winningPlay(trick, ctx);
        const power = (c) => cardPower(c, ctx, led);
        const beats = (c) => power(c) > power(best.card);
        const winners = legal.filter(beats);
        const losers = legal.filter(c => !beats(c));
        const last = trick.length === (ctx.misere ? PLAYERS - 2 : PLAYERS - 1);
        if (ctx.misere) {
            if (seat === declarer) card = losers.length ? highest(losers, ctx, led) : (last ? highest : lowest)(winners, ctx, led);
            else if (trick.some(t => t.seat === declarer)) {
                // 落札した人が勝っていれば上を出さない。負けていれば、危ない高い札を手放す
                card = best.seat === declarer ? (losers.length ? highest(losers, ctx, led) : lowest(winners, ctx, led)) : highest(legal, ctx, led);
            } else card = lowest(legal, ctx, led);
        } else {
            const partnerWins = best.seat === partnerOf(seat) && (last || power(best.card) >= (effSuit(best.card, ctx) === ctx.trump ? 119 : 20));
            if (partnerWins || !winners.length) card = lowest(losers.length ? losers : legal, ctx, led);
            else card = last ? lowest(winners, ctx, led) : (trick.length === 2 ? highest : lowest)(winners, ctx, led);
        }
    }
    const naming = trick.length === 0 && card === JOKER && !ctx.trump && !ctx.jokerSuit && jokerLeadSuits(ctx).length > 0;
    let suit = null;
    if (naming) {
        const open = jokerLeadSuits(ctx);
        suit = [...open].sort((a, b) => hand.filter(c => c[1] === b).length - hand.filter(c => c[1] === a).length)[0];
    }
    return { card, suit };
}

function lead(seat, legal, ctx, contract, unseen) {
    const groups = bySuit(legal.filter(c => c !== JOKER), ctx);
    if (ctx.misere) {
        if (!Object.keys(groups).length) return legal[0];
        const lows = Object.values(groups).map(cards => lowest(cards, ctx, null));
        // 落札した人は、いちばん低い札から。ほかの人も低い札で誘う
        return lows.reduce((a, b) => (height(b) < height(a) ? b : a));
    }
    const ours = teamOf(seat) === teamOf(contract.seat);
    const trumps = ctx.trump ? legal.filter(c => effSuit(c, ctx) === ctx.trump) : [];
    const outTrumps = ctx.trump ? unseen.filter(c => effSuit(c, ctx) === ctx.trump).length : 0;
    if (ours && trumps.length && outTrumps > 0) {
        const top = highest(trumps, ctx, ctx.trump);
        if (top === JOKER || isMaster(top, ctx, unseen)) return top;
        if (trumps.length >= 4) return lowest(trumps, ctx, ctx.trump);
    }
    const side = legal.filter(c => c !== JOKER && effSuit(c, ctx) !== ctx.trump);
    const masters = side.filter(c => isMaster(c, ctx, unseen));
    if (masters.length) return highest(masters, ctx, null);
    if (side.length) {
        const sides = Object.entries(groups).filter(([s]) => s !== ctx.trump).map(([, cards]) => cards);
        const longest = sides.sort((a, b) => b.length - a.length)[0];
        return lowest(longest, ctx, null);
    }
    return highest(legal, ctx, ctx.trump);
}

// ---- 配り直しと試し ----

// 出された札から分かる、席ごとの「持っていないスート」
export function voidsOf(tricks, ctx) {
    const voids = Array.from({ length: PLAYERS }, () => new Set());
    for (const plays of tricks) {
        if (!plays.length) continue;
        const led = ledSuit(plays, ctx);
        if (led === 'X') continue;
        plays.slice(1).forEach(p => { if (effSuit(p.card, ctx) !== led) voids[p.seat].add(led); });
    }
    return voids;
}

// unseen を、各席の枚数（need）と残り（山）に配る。持っていないはずのスートは配らない
export function deal(unseen, need, voids, ctx, random) {
    for (let attempt = 0; attempt < 30; attempt++) {
        const cards = [...unseen];
        for (let i = cards.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [cards[i], cards[j]] = [cards[j], cards[i]];
        }
        const hands = need.map(() => []);
        const rest = [];
        // 制約の多い席から埋める
        const order = need.map((_, s) => s).filter(s => need[s] > 0).sort((a, b) => voids[b].size - voids[a].size);
        const strict = attempt < 29;
        for (const card of cards) {
            const seat = order.find(s => hands[s].length < need[s] && (!strict || !voids[s].has(effSuit(card, ctx))));
            if (seat === undefined) rest.push(card);
            else hands[seat].push(card);
        }
        if (hands.every((h, s) => h.length === need[s])) return { hands, rest };
    }
    return null;
}

/*
 * 終わりまで基本の出し方で打つ。state: { hands, trick, turn, taken, ledSuits, played }
 * 戻り値: 組ごとの点の動き
 */
export function playOut(state, contract, jokerSuit) {
    const hands = state.hands.map(h => [...h]);
    const taken = [...state.taken];
    const ledSuits = [...state.ledSuits];
    const ctx = contextOf(contract, jokerSuit, ledSuits);
    const out = ctx.misere ? partnerOf(contract.seat) : null;
    const size = out === null ? PLAYERS : PLAYERS - 1;
    let trick = [...state.trick];
    let turn = state.turn;
    const unseen = new Set(hands.flat());
    for (let guard = 0; guard < 60 && hands[turn].length; guard++) {
        // まだ見ていない札は、最初に出すときしか使わないので、そのときだけ作る
        const { card, suit } = basicPlay({
            seat: turn, hand: hands[turn], trick, ctx, contract,
            unseen: trick.length ? [] : [...unseen].filter(c => !hands[turn].includes(c))
        });
        hands[turn].splice(hands[turn].indexOf(card), 1);
        unseen.delete(card);
        const play = { seat: turn, card };
        if (!trick.length) {
            play.led = suit ?? effSuit(card, ctx);
            if (play.led !== 'X' && !ledSuits.includes(play.led)) ledSuits.push(play.led);
        }
        trick.push(play);
        if (trick.length < size) {
            do turn = (turn + 1) % PLAYERS; while (turn === out);
            continue;
        }
        turn = winningPlay(trick, ctx).seat;
        taken[turn]++;
        trick = [];
        if (ctx.misere && turn === contract.seat) break;
    }
    return handScore(contract, taken);
}

// 競りの試し：この手札で contract を落札したとして、成功する割合
export function biddingTrial(hand, contract, random, samples) {
    const unseen = DECK.filter(c => !hand.includes(c));
    const none = Array.from({ length: PLAYERS }, () => new Set());
    const seat = contract.seat;
    const out = contract.kind === 'tricks' ? null : partnerOf(seat);
    let made = 0;
    for (let i = 0; i < samples; i++) {
        const need = [0, 0, 0, 0].map((_, s) => (s === seat ? 0 : HAND_SIZE));
        const { hands, rest } = deal(unseen, need, none, { trump: null, jokerSuit: null }, random);
        const { cards, jokerSuit } = chooseDiscard([...hand, ...rest], contract);
        hands[seat] = [...hand, ...rest].filter(c => !cards.includes(c));
        if (out !== null) hands[out] = [];
        const ctx = contextOf(contract, jokerSuit, []);
        const sorted = hands.map(h => sortCards(h, ctx));
        if (playOut({ hands: sorted, trick: [], turn: seat, taken: [0, 0, 0, 0], ledSuits: [] }, contract, jokerSuit).made) made++;
    }
    return made / samples;
}
