/**
 * CPU の読み（DOM に依存しない）
 * - basicExchange・basicPlay：「ふつう」の基本の決め方。見えている札だけで決める（読みの続きを進めるときにも使う）
 * - searchExchange：「つよい」の交換。捨てる枚数ごとに、引く札を何通りか配り直し、宣言（ポイント・シークエンス・セット）の点の差の平均で比べる
 * - searchPlay：「つよい」のトリック。見えていない札（相手の手札）を、見えている情報（出た札・宣言で見せた札・スートを持っていないと分かった札）に
 *   合うように配り直して（サンプル）、候補の札ごとに、その続きを「基本の決め方」で進め、点の差の平均がよい手を選ぶ
 * 乱数は呼び出し側から受け取る（ゲームの乱数は使わない）
 */

import Game, { DECK, suitOf, rankIndex, isHigh, otherSeat, analyzeHand, compareDeclarations } from './game.js';
import { shuffle } from './random.js';

const TRICK_VALUE = 0.9;       // トリックを1つ取る値打ち（多数の10点を12で割ったくらい）
const EXCHANGE_KEEP = 3.2;     // 「ふつう」の交換：これより残したい度合いが低い札を捨てる

// ---- 見えていない札 ----

// まだ出ていなくて、自分も持っていない札（相手の手札か山札の中）
export function unseenCards(view) {
    const seen = new Set([...view.hand, ...view.discards]);
    view.history.forEach(h => h.cards.forEach(t => seen.add(t.card)));
    view.trick.forEach(t => seen.add(t.card));
    return DECK.filter(c => !seen.has(c));
}

// 相手がもう持っていないと分かったスート（最初のスートに続かなかった）
export function voidSuits(view, seat) {
    const voids = new Set();
    [...view.history.map(h => h.cards), view.trick].forEach(cards => {
        if (cards.length === 2 && cards[1].seat === seat && suitOf(cards[1].card) !== suitOf(cards[0].card)) voids.add(suitOf(cards[0].card));
    });
    return voids;
}

// 見えていない札を決めて、相手の手札を作る
export function sampleOpponentHand(view, random) {
    const opp = otherSeat(view.you);
    const known = view.known[opp];
    const voids = voidSuits(view, opp);
    const pool = shuffle(unseenCards(view).filter(c => !known.includes(c)), random);
    const need = Math.max(0, view.players[opp].count - known.length);
    const hand = [...known];
    const rest = [];
    for (const card of pool) {
        if (hand.length - known.length < need && !voids.has(suitOf(card))) hand.push(card);
        else rest.push(card);
    }
    while (hand.length - known.length < need && rest.length > 0) hand.push(rest.pop());
    return hand;
}

// ---- 交換 ----

// 手札の中での、その札の残したい度合い（小さいほど先に捨てる）
export function keepValues(hand) {
    const info = analyzeHand(hand);
    const best = info.point?.suit;
    const inRun = new Set(info.sequences.flatMap(s => s.cards));
    return hand.map(card => {
        const suit = suitOf(card);
        const r = rankIndex(card);
        let v = r * 0.4;
        if (suit === best) v += 2.5;
        if (inRun.has(card)) v += 3;
        const near = hand.filter(c => c !== card && suitOf(c) === suit && Math.abs(rankIndex(c) - r) <= 2).length;
        v += Math.min(2, near * 0.8);
        if (isHigh(card)) {
            const same = hand.filter(c => rankIndex(c) === r).length;
            if (same >= 3) v += 4;
            else if (same === 2) v += 1.5;
        }
        return { card, value: v };
    }).sort((a, b) => a.value - b.value);
}

// 「ふつう」の交換：残したい度合いの低い札から、必要なだけ捨てる
export function basicExchange(view) {
    const { min, max } = view.exchange;
    const values = keepValues(view.hand);
    const weak = values.filter(v => v.value < EXCHANGE_KEEP).length;
    const count = Math.max(min, Math.min(max, weak));
    return { type: 'exchange', cards: values.slice(0, count).map(v => v.card) };
}

const power = (hand) => hand.filter(c => c[0] === 'A' || c[0] === 'K').length * 0.35;

// 「つよい」の交換：捨てる枚数ごとに、引く札を配り直して、宣言の点の差の平均を比べる
export function searchExchange(view, random, samples) {
    const { min, max } = view.exchange;
    const values = keepValues(view.hand);
    const me = view.you;
    const total = [];
    for (let n = min; n <= max; n++) total.push(0);
    const pool = DECK.filter(c => !view.hand.includes(c));
    for (let s = 0; s < samples; s++) {
        const drawn = shuffle(pool, random);
        for (let n = min; n <= max; n++) {
            const dropped = new Set(values.slice(0, n).map(v => v.card));
            const mine = [...view.hand.filter(c => !dropped.has(c)), ...drawn.slice(0, n)];
            const theirs = drawn.slice(max, max + 12);
            const { gains } = compareDeclarations(me === 0 ? [mine, theirs] : [theirs, mine]);
            total[n - min] += gains[me] - gains[otherSeat(me)] + power(mine) - power(theirs);
        }
    }
    let best = 0;
    total.forEach((value, i) => { if (value > total[best] + 1e-9) best = i; });
    return { type: 'exchange', cards: values.slice(0, min + best).map(v => v.card) };
}

// ---- トリック ----

// 相手が持っている見込み
function oppHas(view, card, unseen) {
    const opp = otherSeat(view.you);
    if (view.known[opp].includes(card)) return 1;
    if (voidSuits(view, opp).has(suitOf(card))) return 0;
    const unknown = unseen.length - view.known[opp].length;
    const need = view.players[opp].count - view.known[opp].length;
    return unknown <= 0 ? 0 : Math.max(0, Math.min(1, need / unknown));
}

// その札を先に出して、取れる見込み（それより強い札を相手が持っていなければ取る）
function winChance(view, card, unseen) {
    let win = 1;
    for (const c of unseen) {
        if (suitOf(c) === suitOf(card) && rankIndex(c) > rankIndex(card)) win *= 1 - oppHas(view, c, unseen);
    }
    return win;
}

// 先に出す札：先に出す1点と、取れる見込み・取られる損を合わせた点が高いもの。同じなら低い札
function lead(view, unseen) {
    let best = null;
    for (const card of view.legal) {
        const win = winChance(view, card, unseen);
        const high = isHigh(card);
        const value = (high ? 1 : 0) + win * TRICK_VALUE - (1 - win) * (TRICK_VALUE + (high ? 1 : 0.3)) - rankIndex(card) * 0.03;
        if (!best || value > best.value + 1e-9) best = { card, value };
    }
    return best.card;
}

// 受ける側：取れるなら、取れる札のうちいちばん低い札。取れなければ、残す値打ちのいちばん低い札
function follow(view, unseen) {
    const led = view.trick[0].card;
    const winners = view.legal.filter(c => suitOf(c) === suitOf(led) && rankIndex(c) > rankIndex(led));
    if (winners.length > 0) return winners.reduce((a, b) => (rankIndex(b) < rankIndex(a) ? b : a));
    let best = null;
    for (const card of view.legal) {
        const value = winChance(view, card, unseen) * (TRICK_VALUE + 1) + (isHigh(card) ? 0.3 : 0) + rankIndex(card) * 0.02;
        if (!best || value < best.value - 1e-9) best = { card, value };
    }
    return best.card;
}

// 「ふつう」の基本の決め方：自分から見える情報だけで、操作を1つ返す（自分の番でなければ null）
export function basicPlay(view) {
    if (view.legal.length === 0) return null;
    if (view.legal.length === 1) return { type: 'play', card: view.legal[0] };
    const unseen = unseenCards(view);
    return { type: 'play', card: view.trick.length === 0 ? lead(view, unseen) : follow(view, unseen) };
}

export function basicCommand(view) {
    if (view.phase === 'exchange') return view.exchange ? basicExchange(view) : null;
    return basicPlay(view);
}

// ---- 試す ----

// 読みの途中で使う軽いビュー（コピーを作らない）
function quickView(game, seat) {
    return {
        you: seat, hand: game.players[seat].hand, discards: game.players[seat].discards, legal: game.legalFor(seat),
        trick: game.trick, history: game.history, known: game.knownCards(), players: game.players.map(p => ({ count: p.hand.length })), phase: game.phase
    };
}

const stateOf = (view) => ({
    deals: view.deals, players: view.players, scores: view.scores, round: view.round, dealer: view.dealer, elder: view.elder, exchanged: view.exchanged,
    declaration: view.declaration, revealed: view.revealed, trick: view.trick, history: view.history, turn: view.turn
});

// ディールの終わりまで、基本の決め方で進める
function rollout(game) {
    for (let i = 0; i < 40 && game.dealResult === null && !game.isOver(); i++) {
        const seat = game.turn;
        const command = basicPlay(quickView(game, seat));
        if (!command || !game.applyCommand(seat, command)) game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
    }
}

// 「つよい」のトリック：候補の札ごとに、サンプルの配りで進めた点の差（自分−相手）の平均を比べる
export function searchPlay(view, random, samples) {
    const list = view.legal;
    if (list.length <= 1) return list.length === 1 ? { type: 'play', card: list[0] } : null;
    const me = view.you;
    const opp = otherSeat(me);
    const state = stateOf(view);
    const total = list.map(() => 0);
    for (let s = 0; s < samples; s++) {
        const hands = [];
        hands[me] = [...view.hand];
        hands[opp] = sampleOpponentHand(view, random);
        list.forEach((card, i) => {
            const game = Game.forSearch(state, hands);
            if (!game.applyCommand(me, { type: 'play', card })) {
                total[i] -= 1000;
                return;
            }
            rollout(game);
            total[i] += game.scores[me] - game.scores[opp];
        });
    }
    let best = 0;
    total.forEach((value, i) => { if (value > total[best] + 1e-9) best = i; });
    return { type: 'play', card: list[best] };
}
