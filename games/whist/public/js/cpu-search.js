/**
 * CPU の読み（DOM に依存しない）
 * 見えていない札を、見えている情報（自分の手札・出た札・親の表向きの札・ついてこなかった人のスート）に合うように配り直して試し（サンプル）、
 * その続きを「基本の出し方」で最後まで進めて、組の得点の平均で手を選ぶ（「つよい」が使う）
 * 乱数は呼び出し側から受け取る（ゲームの乱数は使わない）
 */

import { DECK, SUITS, suitOf, rankIndex, cardPower, cardValue, legalCards, trickWinner, teamOf, handScore } from './game.js';
import { shuffle } from './random.js';

export const lowestValue = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) < cardValue(a, trump) ? b : a));
export const highestValue = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) > cardValue(a, trump) ? b : a));

// 始めるときの札：切り札が多くて強ければ切り札から。ほかは、エース（長いスートから）、なければ長いスートの一番低い札
export function basicLead(legal, trump) {
    const trumps = legal.filter(c => suitOf(c) === trump);
    const off = legal.filter(c => suitOf(c) !== trump);
    if (off.length === 0) return trumps.some(c => rankIndex(c) >= 11) ? highestValue(trumps, trump) : lowestValue(trumps, trump);
    if (trumps.length >= 5 && trumps.some(c => rankIndex(c) >= 11)) return highestValue(trumps, trump);
    const length = (suit) => off.filter(c => suitOf(c) === suit).length;
    const aces = off.filter(c => c[0] === 'A').sort((a, b) => length(suitOf(b)) - length(suitOf(a)));
    if (aces.length > 0) return aces[0];
    const suit = SUITS.filter(s => s !== trump).reduce((best, s) => (length(s) > length(best) ? s : best));
    return lowestValue(off.filter(c => suitOf(c) === suit), trump);
}

// 基本の出し方（「ふつう」の出し方で、読みの続きを進めるときにも使う。見えている札だけで決める）
// ctx：{ legal, trick, trump, seat }
export function basicPlay({ legal, trick, trump, seat }) {
    if (legal.length === 1) return legal[0];
    if (trick.length === 0) return basicLead(legal, trump);
    const led = suitOf(trick[0].card);
    const top = trick.reduce((best, t) => (cardPower(t.card, trump, led) > cardPower(best.card, trump, led) ? t : best));
    // 味方が勝っているなら、一番低い札
    if (teamOf(top.seat) === teamOf(seat)) return lowestValue(legal, trump);
    const topPower = cardPower(top.card, trump, led);
    const winners = legal.filter(c => cardPower(c, trump, led) > topPower);
    if (winners.length > 0) return winners.reduce((a, b) => (cardPower(b, trump, led) < cardPower(a, trump, led) ? b : a));
    return lowestValue(legal, trump);
}

// ---- 試す ----

// 状態：{ hands, trump, trick, turn, teamTricks }。続きを最後まで進めて、組ごとのトリック数を返す
export function playOut(state) {
    const { trump } = state;
    const hands = state.hands.map(h => [...h]);
    const trick = state.trick.map(t => ({ ...t }));
    const teamTricks = [...state.teamTricks];
    let turn = state.turn;
    for (let guard = 0; guard < 60; guard++) {
        const hand = hands[turn];
        if (hand.length === 0) break;
        const legal = legalCards(hand, trick);
        const card = basicPlay({ legal, trick, trump, seat: turn });
        hand.splice(hand.indexOf(card), 1);
        trick.push({ seat: turn, card });
        if (trick.length < 4) {
            turn = (turn + 1) % 4;
            continue;
        }
        const winner = trickWinner(trick, trump);
        teamTricks[teamOf(winner)]++;
        trick.length = 0;
        turn = winner;
        if (hands[winner].length === 0) break;
    }
    return teamTricks;
}

// 組 team から見た、1回の配りの結果（点の差）に、トリックの差を少し足したもの
export function utility(teamTricks, team) {
    const { team: scorer, points } = handScore(teamTricks);
    return (scorer === team ? points : -points) + 0.1 * (teamTricks[team] - teamTricks[1 - team]);
}

// 見えていない札を、各席に配る。voids：席ごとの「持っていないスート」。forced：席ごとの「持っているとわかっている札」
// need：席ごとの、残りの枚数（自分の席は 0）
export function dealUnknown(pool, need, voids, forced, random) {
    const hands = need.map((_, seat) => [...(forced[seat] ?? [])]);
    const left = need.map((n, seat) => n - hands[seat].length);
    for (const card of shuffle([...pool], random)) {
        const suit = suitOf(card);
        let seats = left.map((n, seat) => (n > 0 && !voids[seat].has(suit) ? seat : -1)).filter(seat => seat >= 0);
        if (seats.length === 0) seats = left.map((n, seat) => (n > 0 ? seat : -1)).filter(seat => seat >= 0);
        if (seats.length === 0) continue;
        let pick = random() * seats.reduce((sum, seat) => sum + left[seat], 0);
        let seat = seats[seats.length - 1];
        for (const s of seats) {
            pick -= left[s];
            if (pick < 0) {
                seat = s;
                break;
            }
        }
        hands[seat].push(card);
        left[seat]--;
    }
    return hands;
}

// ビューから、出す手を選ぶための情報を集める
export function knowledgeOf(view) {
    const me = view.you;
    const voids = [0, 1, 2, 3].map(() => new Set());
    const note = (plays) => {
        if (plays.length === 0) return;
        const led = suitOf(plays[0].card);
        plays.slice(1).forEach(p => { if (suitOf(p.card) !== led) voids[p.seat].add(led); });
    };
    view.tricksDone.forEach(t => note(t.plays));
    note(view.trick);
    const seen = new Set([...view.hand, ...view.played]);
    const forced = {};
    // 親は、表向きの札をまだ手元に置いている
    if (view.trumpHeld && view.dealer !== me && view.trumpCard) forced[view.dealer] = [view.trumpCard];
    if (view.trumpCard) seen.add(view.trumpCard);
    const pool = DECK.filter(c => !seen.has(c));
    const need = view.players.map((p, seat) => (seat === me ? 0 : p.count));
    return { me, trump: view.trump, voids, forced, pool, need };
}

// 出す手を、読みで選ぶ。legal から1枚
export function searchPlay(view, random, samples) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    const know = knowledgeOf(view);
    const { me, trump } = know;
    const myTeam = teamOf(me);
    const totals = legal.map(() => 0);
    for (let s = 0; s < samples; s++) {
        const dealt = dealUnknown(know.pool, know.need, know.voids, know.forced, random);
        legal.forEach((card, i) => {
            const hands = dealt.map(h => [...h]);
            hands[me] = view.hand.filter(c => c !== card);
            const trick = [...view.trick.map(t => ({ ...t })), { seat: me, card }];
            let teamTricks = [...view.teamTricks];
            let turn;
            if (trick.length === 4) {
                const winner = trickWinner(trick, trump);
                teamTricks[teamOf(winner)]++;
                trick.length = 0;
                turn = winner;
                if (hands[winner].length === 0) {
                    totals[i] += utility(teamTricks, myTeam);
                    return;
                }
            } else {
                turn = (me + 1) % 4;
            }
            teamTricks = playOut({ hands, trump, trick, turn, teamTricks });
            totals[i] += utility(teamTricks, myTeam);
        });
    }
    // 平均が同じなら、価値の低い札を出す
    let best = 0;
    legal.forEach((card, i) => {
        if (totals[i] > totals[best] + 1e-9 || (Math.abs(totals[i] - totals[best]) <= 1e-9 && cardValue(card, trump) < cardValue(legal[best], trump))) best = i;
    });
    return legal[best];
}
