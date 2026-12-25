/**
 * CPU の読みの部品：手札の見積もり・伏せる札・基本の出し方・見えない札の配り直しと最後までの試し
 * どれも、その席から見える情報だけを受け取る
 */

import { shuffle } from './random.js';
import {
    CHIEN_SIZE, DECK, SUITS, EXCUSE, PETIT, HAND_SIZES,
    isTrump, isKing, isBout, suitOf, rankIndex, trumpNumber, cardValue, ledSuit, winningPlay, legalCards, discardable,
    sortCards, tallyTricks, petitAtEnd, handScore
} from './rules.js';

const low = (cards) => cards.reduce((a, b) => (cardValue(b) < cardValue(a) || (cardValue(b) === cardValue(a) && rankIndex(b) < rankIndex(a)) ? b : a));
const rich = (cards) => cards.reduce((a, b) => (cardValue(b) > cardValue(a) || (cardValue(b) === cardValue(a) && rankIndex(b) < rankIndex(a)) ? b : a));
const weakest = (cards) => cards.reduce((a, b) => (rankIndex(b) < rankIndex(a) ? b : a));

// ---- 手札の見積もり ----

export function handStrength(hand, players) {
    const trumps = hand.filter(isTrump);
    let points = 0;
    for (const card of hand) {
        if (card === 'a21') points += 10;
        else if (card === EXCUSE) points += 8;
        else if (card === PETIT) points += trumps.length >= (players === 3 ? 9 : 7) ? 8 : 2;
        else if (isTrump(card)) points += trumpNumber(card) >= 16 ? 4 : 2;
        else points += { K: 6, Q: 3, C: 1.5 }[card[0]] ?? 0;
    }
    if (trumps.length >= (players === 3 ? 8 : 6)) {
        for (const suit of SUITS) {
            const length = hand.filter(c => suitOf(c) === suit).length;
            if (length === 0) points += 5;
            else if (length === 1) points += 3;
        }
    }
    // 切り札の枚数が多いほど、取りやすい
    points += Math.max(0, trumps.length - (players === 3 ? 8 : 6)) * 2;
    return points;
}

// 場の札を取ったあと、伏せる6枚：短いスートを空にして、点の高い札を逃がす
export function chooseDiscard(hand) {
    const rule = discardable(hand);
    const chosen = [...rule.forced];
    const room = () => CHIEN_SIZE - chosen.length;
    const plain = rule.cards.filter(c => !isTrump(c));
    const suits = SUITS.map(suit => ({ all: hand.filter(c => suitOf(c) === suit), can: plain.filter(c => suitOf(c) === suit) }))
        .filter(s => s.all.length > 0 && s.all.length === s.can.length)
        .sort((a, b) => a.all.length - b.all.length);
    for (const { can } of suits) {
        if (can.length <= room() && !chosen.includes(can[0])) chosen.push(...can);
    }
    const worth = (card) => (isTrump(card) ? -100 + (21 - trumpNumber(card)) : cardValue(card) * 10 - hand.filter(c => suitOf(c) === suitOf(card)).length);
    const rest = rule.cards.filter(c => !chosen.includes(c)).sort((a, b) => worth(b) - worth(a));
    chosen.push(...rest.slice(0, room()));
    return sortCards(chosen.slice(0, CHIEN_SIZE));
}

// ---- 基本の出し方 ----

// まだ出ていない札の中に、card より強い札がないか
function isMaster(card, hand, played) {
    const suit = suitOf(card);
    return !DECK.some(c => suitOf(c) === suit && rankIndex(c) > rankIndex(card) && !played.has(c) && !hand.includes(c));
}

function lead(state, seat, legal) {
    const hand = state.hands[seat];
    const { played, taker } = state;
    const cards = legal.filter(c => c !== EXCUSE);
    const trumps = cards.filter(c => isTrump(c) && c !== PETIT);
    const plain = cards.filter(c => !isTrump(c));
    const bySuit = SUITS.map(s => plain.filter(c => suitOf(c) === s)).filter(g => g.length > 0).sort((a, b) => b.length - a.length);
    const king = plain.find(c => isMaster(c, hand, played) && (isKing(c) ? !state.cut.has(suitOf(c)) : false));
    if (seat === taker) {
        // 宣言した人は、切り札が多ければ切り札で相手の切り札を減らす
        if (trumps.length >= 4) {
            const best = trumps.reduce((a, b) => (rankIndex(b) > rankIndex(a) ? b : a));
            return isMaster(best, hand, played) ? best : weakest(trumps);
        }
        if (king) return king;
        if (bySuit.length > 0) return low(bySuit[0]);
    } else {
        if (king && !state.seenSuit.has(suitOf(king))) return king;
        // 相手側は、長いスートを低く出して、宣言した人に切り札を使わせる
        if (bySuit.length > 0) return low(bySuit[0]);
    }
    if (trumps.length > 0) return weakest(trumps);
    return cards[0] ?? legal[0];
}

/*
 * 1枚選ぶ。state: { n, taker, hands, trick, played（出た札の Set）, seenSuit（出たスート）, cut（切られたスート） }
 */
export function basicPlay(state, seat) {
    const hand = state.hands[seat];
    const legal = legalCards(hand, state.trick);
    if (legal.length === 1) return legal[0];
    // 愚者は、最後の1枚に残さない
    if (hand.length === 2 && legal.includes(EXCUSE)) return EXCUSE;
    if (state.trick.length === 0) return lead(state, seat, legal);
    const cards = legal.filter(c => c !== EXCUSE);
    if (cards.length === 0) return EXCUSE;
    const win = winningPlay(state.trick);
    const mine = (seat === state.taker) === (win.seat === state.taker);
    const last = state.trick.length === state.n - 1;
    const beats = (card) => winningPlay([...state.trick, { seat, card }]).seat === seat;
    const value = state.trick.reduce((s, t) => s + cardValue(t.card), 0);
    if (mine && win.card !== EXCUSE) {
        const safe = last || isMaster(win.card, hand, state.played) || (seat !== state.taker && state.trick.some(t => t.seat === state.taker));
        if (safe) {
            if (cards.includes(PETIT)) return PETIT;
            const gifts = cards.filter(c => !isTrump(c));
            return gifts.length > 0 ? rich(gifts) : weakest(cards);
        }
        return low(cards.some(c => !beats(c)) ? cards.filter(c => !beats(c)) : cards);
    }
    const winners = cards.filter(beats);
    if (winners.length > 0) {
        if (last) {
            if (winners.includes(PETIT)) return PETIT;
            const plain = winners.filter(c => !isTrump(c) || isBout(c));
            return plain.length > 0 ? rich(plain) : weakest(winners);
        }
        const usable = winners.filter(c => c !== PETIT);
        if (usable.length > 0) {
            const king = usable.find(c => isKing(c));
            if (king && !state.seenSuit.has(suitOf(king))) return king;
            const master = usable.filter(c => isMaster(c, hand, state.played));
            if (master.length > 0 && value >= 8) return weakest(master);
            const cheap = weakest(usable);
            // 切り札の1が出ていたら、上から押さえる
            if (state.trick.some(t => t.card === PETIT)) return master.length > 0 ? weakest(master) : usable.reduce((a, b) => (rankIndex(b) > rankIndex(a) ? b : a));
            if (isTrump(cheap) || cardValue(cheap) <= 1) return cheap;
        }
    }
    const losers = cards.filter(c => !beats(c) && c !== PETIT);
    const dump = losers.length > 0 ? low(losers) : low(cards);
    // 取れないのに点のある札を出すしかないときは、愚者でかわす
    if (legal.includes(EXCUSE) && (cardValue(dump) >= 3 || dump === PETIT)) return EXCUSE;
    return dump;
}

// ---- 最後まで試す ----

export function stateFrom({ n, taker, hands, trick, tricks }) {
    const state = { n, taker, hands, trick: [...trick], tricks: [...tricks], played: new Set(), seenSuit: new Set(), cut: new Set() };
    for (const t of tricks) note(state, t.plays);
    note(state, trick);
    return state;
}

function note(state, plays) {
    const led = ledSuit(plays);
    for (const { card } of plays) {
        state.played.add(card);
        if (led && led !== 'a' && isTrump(card)) state.cut.add(led);
    }
    if (led) state.seenSuit.add(led);
}

export function playCard(state, seat, card) {
    state.hands[seat].splice(state.hands[seat].indexOf(card), 1);
    state.trick.push({ seat, card });
    state.played.add(card);
    if (state.trick.length < state.n) return (seat + 1) % state.n;
    const first = state.trick[0];
    const chelem = first.card === EXCUSE && state.hands.every(h => h.length === 0) && state.tricks.every(t => (t.winner === state.taker) === (first.seat === state.taker));
    const winner = chelem ? first.seat : winningPlay(state.trick).seat;
    note(state, state.trick);
    state.tricks.push({ plays: state.trick, winner });
    state.trick = [];
    return winner;
}

// turn から最後まで基本の出し方で進め、宣言した人の点（相手1人ごと）を返す
export function playOut(state, turn, bid, extra) {
    let seat = turn;
    while (state.hands[seat].length > 0) seat = playCard(state, seat, basicPlay(state, seat));
    const { half, bouts } = tallyTricks(state.tricks, state.taker, extra);
    return handScore({ bid, half, bouts, petit: petitAtEnd(state.tricks, state.taker) });
}

// ---- 宣言の見積もり ----

/**
 * 見えない札を配り直して、宣言した場合を最後まで試す。{ made（成功した割合）, score（点の平均） }
 */
export function simulateBid({ seat, hand, players, dealer, bid }, samples, rand) {
    const unseen = DECK.filter(c => !hand.includes(c));
    let made = 0;
    let score = 0;
    for (let i = 0; i < samples; i++) {
        const deck = shuffle([...unseen], rand);
        const hands = Array.from({ length: players }, (_, s) => (s === seat ? [...hand] : deck.splice(0, HAND_SIZES[players])));
        const chien = deck;
        let extra = [];
        if (bid === 'petite' || bid === 'garde') {
            hands[seat].push(...chien);
            extra = chooseDiscard(hands[seat]);
            hands[seat] = hands[seat].filter(c => !extra.includes(c));
        } else if (bid === 'sans') extra = chien;
        const result = playOut(stateFrom({ n: players, taker: seat, hands, trick: [], tricks: [] }), (dealer + 1) % players, bid, extra);
        if (result.made) made++;
        score += result.score;
    }
    return { made: made / samples, score: score / samples };
}

// ---- 見えない札の配り直し ----

// 出し方から分かる、持っていないスートと切り札の上限
export function knownVoids(tricks, players) {
    const voids = Array.from({ length: players }, () => new Set());
    const cap = new Array(players).fill(22);
    for (const plays of tricks) {
        const led = ledSuit(plays);
        let high = 0;
        let ledShown = false;
        for (const { seat, card } of plays) {
            if (card === EXCUSE) continue;
            if (ledShown && led) {
                if (suitOf(card) !== led) {
                    voids[seat].add(led);
                    if (led !== 'a' && !isTrump(card)) voids[seat].add('a');
                }
                if (isTrump(card) && trumpNumber(card) < high) cap[seat] = Math.min(cap[seat], high);
            }
            ledShown = true;
            high = Math.max(high, trumpNumber(card));
        }
    }
    return { voids, cap };
}

/**
 * 見えない札を、分かっていることに合わせて配る。{ hands, hidden（伏せ札か場の札） }
 * info: { seat, hand, players, counts, unseen, voids, cap, fixed（持ち主の分かる札 Map）, hiddenSize, hiddenOk(card), takerOnly(card), taker }
 */
export function deal(info, rand) {
    const { seat, hand, players, counts, unseen, voids, cap, fixed, hiddenSize, hiddenOk } = info;
    const hands = Array.from({ length: players }, (_, s) => (s === seat ? [...hand] : []));
    for (const [card, owner] of fixed) hands[owner].push(card);
    const room = hands.map((h, s) => (s === seat ? 0 : Math.max(0, counts[s] - h.length)));
    room.push(hiddenSize);
    const hidden = [];
    const can = (card, slot) => {
        if (slot === players) return hiddenOk(card);
        const suit = card === EXCUSE ? null : suitOf(card);
        return !(suit && voids[slot].has(suit)) && !(isTrump(card) && trumpNumber(card) > cap[slot]);
    };
    const cards = shuffle([...unseen], rand)
        .map(card => ({ card, slots: room.map((_, s) => s).filter(s => room[s] > 0 && can(card, s)) }))
        .sort((a, b) => a.slots.length - b.slots.length);
    for (const { card, slots } of cards) {
        let open = slots.filter(s => room[s] > 0);
        if (open.length === 0) open = room.map((_, s) => s).filter(s => room[s] > 0);
        if (open.length === 0) break;
        let r = rand() * open.reduce((sum, s) => sum + room[s], 0);
        const slot = open.find(s => (r -= room[s]) < 0) ?? open[0];
        room[slot]--;
        if (slot === players) hidden.push(card);
        else hands[slot].push(card);
    }
    return { hands, hidden };
}
