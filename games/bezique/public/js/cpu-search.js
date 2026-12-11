/**
 * CPU の読み（DOM に依存しない）
 * - basicCommand：「ふつう」の基本の決め方。見えている札だけで決める（読みの続きを進めるときにも使う）
 * - searchCommand：「つよい」の読み。見えていない札（相手の手札と山札の中身）を、見えている情報に合うように配り直して
 *   （サンプル）、候補の手ごとにその続きを「基本の決め方」で進め、点（メルド・ブリスク）の差の平均がよい手を選ぶ
 * 乱数は呼び出し側から受け取る（ゲームの乱数は使わない）
 */

import Game, { DECK, suitOf, rankIndex, pointsOf, otherSeat, meldOptions, BRISQUE_POINTS } from './game.js';
import { shuffle } from './random.js';
import { cpuView } from './game-view.js';

// card が、最初に出された札 led に勝つか（同じ札なら勝たない）
export const beats = (card, led, trump) => (suitOf(card) === suitOf(led) ? rankIndex(card) > rankIndex(led) : suitOf(card) === trump);

const lowestBy = (cards, cost) => cards.reduce((a, b) => (cost(b) < cost(a) ? b : a));
const highestBy = (cards, cost) => cards.reduce((a, b) => (cost(b) > cost(a) ? b : a));

// 自分が持っている札（手札と場の札）
const ownCards = (view) => [...view.hand, ...view.players[view.you].table.map(t => t.card)];
const countOf = (cards, card) => cards.filter(c => c === card).length;

// 札を残したい度合い（小さいほど先に手放す）：切り札の7は、出せば10点なので真っ先に。
// 切り札・メルドの種になる札は大きく
function keepValue(card, view, own) {
    const trump = view.trump;
    const suit = suitOf(card);
    if (card === `7${trump}`) return -50;
    let v = pointsOf(card) * 0.9 + rankIndex(card) * 0.35;
    if (suit === trump) {
        v += 3;
        if (rankIndex(card) >= 3) v += 3; // J 以上は、シークエンスの種
    }
    if (card[0] === 'K' || card[0] === 'Q') {
        const mate = `${card[0] === 'K' ? 'Q' : 'K'}${suit}`;
        if (own.includes(mate)) v += suit === trump ? 9 : 5;
    }
    if (card === 'QS' || card === 'JD') {
        v += own.includes(card === 'QS' ? 'JD' : 'QS') ? 7 : 2;
    }
    if (['A', 'K', 'Q', 'J'].includes(card[0])) {
        const kinds = new Set(own.filter(c => c[0] === card[0]).map(suitOf)).size;
        if (kinds >= 3) v += 3 * (kinds - 2);
    }
    return v;
}

// まだ出ていなくて、自分も持っていない札（相手の手札か山札の中）。同じ札が2枚あるので、重ねて数える
export function unseenCards(view) {
    const remain = new Map();
    DECK.forEach(c => remain.set(c, (remain.get(c) ?? 0) + 1));
    const take = (card) => { if ((remain.get(card) ?? 0) > 0) remain.set(card, remain.get(card) - 1); };
    view.hand.forEach(take);
    view.players.forEach(p => p.table.forEach(t => take(t.card)));
    view.played.forEach(take);
    if (view.trumpCard) take(view.trumpCard);
    const list = [];
    remain.forEach((n, card) => { for (let i = 0; i < n; i++) list.push(card); });
    return list;
}

// そのスートの中で、まだ見えていない札のどれよりも高いか（出せばそのスートで勝てる札）
function isMaster(card, unseen) {
    return !unseen.some(c => suitOf(c) === suitOf(card) && rankIndex(c) >= rankIndex(card));
}

// 先に出す札
function lead(view, own) {
    const cards = view.legal;
    // 切り札の7は、出せば10点
    if (cards.includes(`7${view.trump}`)) return `7${view.trump}`;
    if (view.strict) {
        const unseen = unseenCards(view);
        const masters = cards.filter(c => isMaster(c, unseen) && (suitOf(c) === view.trump || !unseen.some(u => suitOf(u) === view.trump)));
        if (masters.length > 0) return highestBy(masters, pointsOf);
    }
    const nonTrump = cards.filter(c => suitOf(c) !== view.trump);
    const pool = nonTrump.length > 0 ? nonTrump : cards;
    return lowestBy(pool, c => keepValue(c, view, own));
}

// 受ける側
function follow(view, own) {
    const led = view.trick[0].card;
    const winners = view.legal.filter(c => beats(c, led, view.trump));
    const worth = pointsOf(led);
    if (winners.length > 0) {
        const plain = winners.filter(c => suitOf(c) !== view.trump);
        // メルドを宣言できる手がありそうなら、トリックを取る値打ちが高い
        const potential = view.strict ? 0 : meldOptions(view.hand, view.players[view.you].table, view.trump).reduce((m, o) => Math.max(m, o.points), 0);
        const want = worth + (potential >= 20 ? 12 : 0) + (view.strict ? 6 : 4);
        if (plain.length > 0) {
            const cheap = lowestBy(plain, c => keepValue(c, view, own));
            if (view.strict || worth > 0 || potential > 0 || keepValue(cheap, view, own) < 6) return cheap;
        }
        const trumps = winners.filter(c => suitOf(c) === view.trump);
        if (trumps.length > 0 && want >= BRISQUE_POINTS) return lowestBy(trumps, c => keepValue(c, view, own));
    }
    return lowestBy(view.legal, c => keepValue(c, view, own));
}

// 「ふつう」の基本の決め方：自分から見える情報だけで、操作を1つ返す（自分の番でなければ null）
export function basicCommand(view) {
    if (view.phase === 'meld') {
        if (view.meld.length === 0) return { type: 'skip' };
        return { type: 'meld', id: highestBy(view.meld, o => o.points).id };
    }
    if (view.legal.length === 0) return null;
    const own = ownCards(view);
    const card = view.trick.length === 0 ? lead(view, own) : follow(view, own);
    return { type: 'play', card };
}

// ---- 試す ----

// 候補の操作（宣言するメルド・見送り・各札）
export function candidates(view) {
    if (view.phase === 'meld') return [...view.meld.map(o => ({ type: 'meld', id: o.id })), { type: 'skip' }];
    return view.legal.map(card => ({ type: 'play', card }));
}

// 見えていない札を決めて並べる。相手の手札（場に出していない札）と、山札の中身
export function sampleHidden(view, random) {
    const me = view.you;
    const opp = otherSeat(me);
    const unseen = unseenCards(view);
    const oppCount = view.players[opp].hidden;
    // 相手が引いた表向きの切り札は、相手の手の中
    const known = [];
    if (view.trumpTakenBy === opp && unseen.includes(view.trumpFace)) known.push(view.trumpFace);
    const pool = [...unseen];
    known.forEach(c => pool.splice(pool.indexOf(c), 1));
    const rest = shuffle(pool, random);
    const oppHand = [...known, ...rest.splice(0, Math.max(0, oppCount - known.length))];
    const stock = view.trumpCard ? [...rest, view.trumpCard] : rest;
    const hands = [];
    hands[me] = [...view.hand];
    hands[opp] = oppHand;
    return { hands, stock };
}

const stateOf = (view) => ({
    target: view.target, players: view.players, scores: view.scores, round: view.round, dealer: view.dealer, phase: view.phase,
    trump: view.trump, trumpFace: view.trumpFace, trumpTakenBy: view.trumpTakenBy, trick: view.trick, played: view.played,
    turn: view.turn, lastWinner: view.lastWinner
});

// 配りの終わりまで（か、手数の上限まで）、基本の決め方で進める
function rollout(game, limit) {
    for (let i = 0; i < limit && game.dealResult === null && !game.isOver(); i++) {
        const seat = game.turn;
        const command = basicCommand(cpuView(game, seat));
        if (!command || !game.applyCommand(seat, command)) {
            const card = game.legalFor(seat)[0];
            if (card === undefined || !game.applyCommand(seat, { type: 'play', card })) game.applyCommand(seat, { type: 'skip' });
        }
    }
}

// 点（メルドと、ここまでに取ったブリスク）の見積もり
const worthOf = (game, seat) => game.scores[seat] + game.players[seat].brisques * BRISQUE_POINTS;

// 「つよい」の手：候補ごとに、サンプルの配りで進めた点の差（自分−相手）の平均を比べる
export function searchCommand(view, random, samples, limit = 36) {
    const list = candidates(view);
    if (list.length <= 1) return list[0] ?? null;
    const me = view.you;
    const opp = otherSeat(me);
    const state = stateOf(view);
    const total = list.map(() => 0);
    for (let s = 0; s < samples; s++) {
        const { hands, stock } = sampleHidden(view, random);
        list.forEach((command, i) => {
            const game = Game.forSearch(state, hands, stock);
            if (!game.applyCommand(me, command)) {
                total[i] -= 1000;
                return;
            }
            rollout(game, limit);
            const done = game.dealResult;
            let diff = worthOf(game, me) - worthOf(game, opp);
            // 配りが終わったなら、最後のトリックの10点も入っている
            if (done) diff = game.scores[me] - game.scores[opp];
            total[i] += diff;
        });
    }
    let best = 0;
    total.forEach((value, i) => { if (value > total[best] + 1e-9) best = i; });
    return list[best];
}
