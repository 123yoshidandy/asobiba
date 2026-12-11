/**
 * CPU の読み（DOM に依存しない）
 * - basicCommand：「ふつう」の基本の決め方。見えている札だけで決める（読みの続きを進めるときにも使う）
 * - searchCommand：「つよい」の読み。見えていない札（相手の手札と山札の中身）を、見えている情報に合うように配り直して
 *   （サンプル）、候補の手ごとにその続きを「基本の決め方」で配りの終わりまで進め、ゲーム点の平均がよい手を選ぶ
 * 乱数は呼び出し側から受け取る（ゲームの乱数は使わない）
 */

import Game, { DECK, SUITS, suitOf, rankIndex, pointsOf, otherSeat, marriagePoints } from './game.js';
import { shuffle } from './random.js';
import { createGameView } from './game-view.js';

// card が、最初に出された札 led に勝つか
export const beats = (card, led, trump) => (suitOf(card) === suitOf(led) ? rankIndex(card) > rankIndex(led) : suitOf(card) === trump);

const lowestBy = (cards, cost) => cards.reduce((a, b) => (cost(b) < cost(a) ? b : a));
const highestBy = (cards, cost) => cards.reduce((a, b) => (cost(b) > cost(a) ? b : a));

// 札を残したい度合い（小さいほど先に手放す）：切り札は大きく、マリッジの組の片方は少し大きく
function keepValue(card, view) {
    if (suitOf(card) === view.trump) return 100 + pointsOf(card) + rankIndex(card) * 0.1;
    const pair = (card[0] === 'K' || card[0] === 'Q') && view.hand.includes(`${card[0] === 'K' ? 'Q' : 'K'}${suitOf(card)}`);
    return pointsOf(card) + rankIndex(card) * 0.1 + (pair ? 12 : 0);
}

// まだ出ていなくて、自分も持っていない札（相手の手札か山札の中）
function unseenCards(view) {
    const seen = new Set([...view.hand, ...view.played]);
    if (view.trumpCard) seen.add(view.trumpCard);
    return DECK.filter(c => !seen.has(c));
}

// そのスートの中で、まだ見えていない札のどれよりも高いか（山札を閉じたあとは、出せばそのスートで勝てる札）
function isMaster(card, unseen) {
    return !unseen.some(c => suitOf(c) === suitOf(card) && rankIndex(c) > rankIndex(card));
}

// 山札を閉じるかどうか：いまの点と、手札の取れそうな点の合計が66点に近いか
function shouldClose(view) {
    if (!view.canClose) return false;
    const me = view.you;
    const points = view.players[me].points;
    if (points < 30) return false;
    const unseen = unseenCards(view);
    let estimate = points;
    view.hand.forEach(card => {
        if (suitOf(card) === view.trump) estimate += pointsOf(card) * 0.95;
        else if (isMaster(card, unseen)) estimate += pointsOf(card) * 0.85;
    });
    // 持っているマリッジ（まだ宣言していないもの）
    SUITS.forEach(suit => {
        if (view.hand.includes(`K${suit}`) && view.hand.includes(`Q${suit}`) && !view.melds.some(m => m.seat === me && m.suit === suit)) {
            estimate += marriagePoints(suit, view.trump) * (view.players[me].tricks > 0 ? 0.9 : 0.5);
        }
    });
    return estimate >= 72;
}

// 先に出す札（山札があるあいだ）：低い札を捨て札のつもりで出し、相手に点を渡さない
function leadOpen(view) {
    const cards = view.legal;
    const nonTrump = cards.filter(c => suitOf(c) !== view.trump);
    return lowestBy(nonTrump.length > 0 ? nonTrump : cards, c => keepValue(c, view));
}

// 先に出す札（山札がなくなった・閉じたあと）：確実に取れる札から。なければ、手放してよい札
function leadStrict(view) {
    const unseen = unseenCards(view);
    const masters = view.legal.filter(c => isMaster(c, unseen) && (suitOf(c) === view.trump || !unseen.some(u => suitOf(u) === view.trump) || unseen.some(u => suitOf(u) === suitOf(c))));
    const trumps = masters.filter(c => suitOf(c) === view.trump);
    if (trumps.length > 0) return highestBy(trumps, pointsOf);
    if (masters.length > 0) return highestBy(masters, pointsOf);
    return lowestBy(view.legal, c => keepValue(c, view));
}

// 受ける側（山札があるあいだ）
function followOpen(view) {
    const led = view.trick[0].card;
    const me = view.you;
    const winners = view.legal.filter(c => beats(c, led, view.trump));
    const worth = pointsOf(led);
    // 取れば66点に着くなら、一番安い勝つ札で取る
    const finishers = winners.filter(c => view.players[me].points + worth + pointsOf(c) >= 66);
    if (finishers.length > 0) return lowestBy(finishers, c => keepValue(c, view));
    const plain = winners.filter(c => suitOf(c) !== view.trump);
    if (plain.length > 0) {
        const cheap = lowestBy(plain, c => keepValue(c, view));
        if (worth + pointsOf(cheap) >= 4) return cheap;
    } else if (winners.length > 0 && worth >= 10) {
        return lowestBy(winners, c => keepValue(c, view));
    }
    return lowestBy(view.legal, c => keepValue(c, view));
}

// 受ける側（山札がなくなった・閉じたあと）：出せる札は決まりで絞られている。勝てるなら安い勝つ札、勝てないなら一番安い札
function followStrict(view) {
    const led = view.trick[0].card;
    const winners = view.legal.filter(c => beats(c, led, view.trump));
    return lowestBy(winners.length > 0 ? winners : view.legal, c => keepValue(c, view));
}

// 先に出すとき、宣言するマリッジの札：切り札のスートがあればそれ、なければ点の高いほう（K を出す）
function marriageLead(view) {
    if (view.marriage.length === 0) return null;
    const trumps = view.marriage.filter(c => suitOf(c) === view.trump);
    const pool = trumps.length > 0 ? trumps : view.marriage;
    return pool.find(c => c[0] === 'K') ?? pool[0];
}

// 「ふつう」の基本の決め方：自分から見える情報だけで、操作を1つ返す（自分の番でなければ null）
export function basicCommand(view) {
    if (view.legal.length === 0) return null;
    if (view.canSwap) return { type: 'swap' };
    const leading = view.trick.length === 0;
    if (leading) {
        if (shouldClose(view)) return { type: 'close' };
        const card = marriageLead(view);
        if (card) return { type: 'play', card, marry: true };
        return { type: 'play', card: view.strict ? leadStrict(view) : leadOpen(view) };
    }
    return { type: 'play', card: view.strict ? followStrict(view) : followOpen(view) };
}

// ---- 試す ----

// 候補の操作（交換・閉じる・マリッジの宣言あり／なし・各札）
export function candidates(view) {
    if (view.legal.length === 0) return [];
    const list = [];
    if (view.canSwap) list.push({ type: 'swap' });
    if (view.canClose) list.push({ type: 'close' });
    view.legal.forEach(card => {
        if (view.marriage.includes(card)) list.push({ type: 'play', card, marry: true });
        list.push({ type: 'play', card });
    });
    return list;
}

// 見えていない札を決めて並べる。相手の手札（わかっている札を先に入れる）と、山札の中身
export function sampleHidden(view, random) {
    const me = view.you;
    const opp = otherSeat(me);
    const unseen = unseenCards(view);
    const mine = new Set(view.hand);
    const gone = new Set(view.played);
    // 相手が宣言したマリッジの札と、相手が交換で取った札は、まだ出ていなければ相手の手の中
    const must = [];
    view.melds.filter(m => m.seat === opp).forEach(m => [`K${m.suit}`, `Q${m.suit}`].forEach(c => must.push(c)));
    view.swaps.filter(s => s.seat === opp).forEach(s => must.push(s.took));
    const known = [...new Set(must)].filter(c => !mine.has(c) && !gone.has(c) && c !== view.trumpCard && unseen.includes(c));
    const oppCount = view.players[opp].count;
    const rest = shuffle(unseen.filter(c => !known.includes(c)), random);
    const oppHand = [...known, ...rest.splice(0, Math.max(0, oppCount - known.length))];
    const stock = view.trumpCard ? [...rest, view.trumpCard] : rest;
    const hands = [];
    hands[me] = [...view.hand];
    hands[opp] = oppHand;
    return { hands, stock };
}

const stateOf = (view) => ({
    target: view.target, players: view.players, gamePoints: view.gamePoints, round: view.round, dealer: view.dealer, trump: view.trump,
    closedBy: view.closedBy, closeOppTricks: view.closeOppTricks, trick: view.trick, played: view.played, melds: view.melds,
    turn: view.turn, lastWinner: view.lastWinner
});

// 配りの終わりまで、基本の決め方で進める
function rollout(game) {
    for (let i = 0; i < 80 && game.dealResult === null && !game.isOver(); i++) {
        const seat = game.turn;
        const view = createGameView(game, seat, { since: game.logs.length, events: false });
        const command = basicCommand(view);
        if (!command || !game.applyCommand(seat, command)) game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
    }
}

// 「つよい」の手：候補ごとに、サンプルの配りで最後まで進めたゲーム点（自分−相手）の平均を比べる
export function searchCommand(view, random, samples) {
    const list = candidates(view);
    if (list.length <= 1) return list[0] ?? null;
    const me = view.you;
    const state = stateOf(view);
    const total = list.map(() => 0);
    for (let s = 0; s < samples; s++) {
        const { hands, stock } = sampleHidden(view, random);
        list.forEach((command, i) => {
            const game = Game.forSearch(state, hands, stock);
            if (!game.applyCommand(me, command)) {
                total[i] -= 10;
                return;
            }
            rollout(game);
            const result = game.dealResult;
            if (!result) return;
            const diff = game.players[me].points - game.players[otherSeat(me)].points;
            total[i] += (result.winner === me ? result.gain : -result.gain) + diff * 0.002;
        });
    }
    let best = 0;
    total.forEach((value, i) => { if (value > total[best] + 1e-9) best = i; });
    return list[best];
}
