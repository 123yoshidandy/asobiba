/**
 * CPU の読み（DOM に依存しない）
 * 見えていない札を、見えている情報（自分の手札・出た札・ついてこなかった人のスート・表向きの札を取った人・ベロット）に合うように
 * 配り直して試し（サンプル）、その続きを「基本の出し方」で最後まで進めて、組の得点の差の平均で手を選ぶ（「つよい」が使う）
 * 乱数は呼び出し側から受け取る（ゲームの乱数は使わない）
 */

import {
    DECK, SUITS, cardPower, cardValue, cardPoints, isTrump, suitOf, legalCards, trickWinner, trickPoints, teamOf, handResult
} from './game.js';
import { shuffle } from './random.js';

const lowestValue = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) < cardValue(a, trump) ? b : a));
const highestPoints = (cards, trump) => cards.reduce((a, b) => (cardPoints(b, trump) > cardPoints(a, trump) ? b : a));

// 札を出す価値の低い順の、捨て札の選び方：点が低く、価値の低い札
const cheapest = (cards, trump) => cards.reduce((a, b) => {
    const pa = cardPoints(a, trump);
    const pb = cardPoints(b, trump);
    if (pb !== pa) return pb < pa ? b : a;
    return cardValue(b, trump) < cardValue(a, trump) ? b : a;
});

// 基本の出し方（「ふつう」の出し方で、読みの続きを進めるときにも使う。見えている札だけで決める）
// ctx：{ legal, trick, trump, seat, taker }
export function basicPlay({ legal, trick, trump, seat, taker }) {
    if (legal.length === 1) return legal[0];
    const mine = teamOf(seat);
    // 始める
    if (trick.length === 0) {
        const trumps = legal.filter(c => isTrump(c, trump));
        const off = legal.filter(c => !isTrump(c, trump));
        if (off.length === 0) return trumps.reduce((a, b) => (cardValue(b, trump) > cardValue(a, trump) ? b : a));
        const offense = teamOf(taker) === mine;
        // 切り札を決めた組は、強い切り札（J・9）で相手の切り札を吐き出させる
        if (offense && trumps.length >= 2 && (trumps.includes(`J${trump}`) || trumps.includes(`9${trump}`))) {
            return trumps.includes(`J${trump}`) ? `J${trump}` : `9${trump}`;
        }
        const aces = off.filter(c => c[0] === 'A');
        if (aces.length > 0) return aces[0];
        return lowestValue(off, trump);
    }
    // ついていく
    const led = suitOf(trick[0].card);
    const top = trick.reduce((best, t) => (cardPower(t.card, trump, led) > cardPower(best.card, trump, led) ? t : best));
    if (teamOf(top.seat) === mine) {
        // 味方が取る：最後の番か、味方の札が強ければ、点の高い札を乗せる
        const topPower = cardPower(top.card, trump, led);
        const safe = trick.length === 3 || topPower >= 100 + 5 || (topPower >= 10 + 7 && !trick.some(t => isTrump(t.card, trump)));
        if (!safe) return lowestValue(legal, trump);
        const plain = legal.filter(c => !isTrump(c, trump));
        return highestPoints(plain.length > 0 ? plain : legal, trump);
    }
    const topPower = cardPower(top.card, trump, led);
    const winners = legal.filter(c => cardPower(c, trump, led) > topPower);
    if (winners.length > 0) return winners.reduce((a, b) => (cardPower(b, trump, led) < cardPower(a, trump, led) ? b : a));
    return cheapest(legal, trump);
}

// ---- 試す ----

// 状態：{ hands, trump, taker, trick, turn, teamTricks, teamPoints }。続きを最後まで進めて、組ごとのトリック数と点（最後の10点を含む）を返す
export function playOut(state) {
    const { trump, taker } = state;
    const hands = state.hands.map(h => [...h]);
    const trick = state.trick.map(t => ({ ...t }));
    const teamTricks = [...state.teamTricks];
    const teamPoints = [...state.teamPoints];
    let turn = state.turn;
    for (let guard = 0; guard < 40; guard++) {
        const hand = hands[turn];
        if (hand.length === 0) break;
        const legal = legalCards(hand, trick, trump, turn);
        const card = basicPlay({ legal, trick, trump, seat: turn, taker });
        hand.splice(hand.indexOf(card), 1);
        trick.push({ seat: turn, card });
        if (trick.length < 4) {
            turn = (turn + 1) % 4;
            continue;
        }
        const winner = trickWinner(trick, trump);
        teamTricks[teamOf(winner)]++;
        teamPoints[teamOf(winner)] += trickPoints(trick, trump);
        trick.length = 0;
        turn = winner;
        if (hands[winner].length === 0) {
            teamPoints[teamOf(winner)] += 10;
            break;
        }
    }
    return { teamTricks, teamPoints };
}

// 組 team から見た、1回の配りの結果（得点の差）
export function utility(outcome, taker, beloteTeam, team) {
    const result = handResult({ takerTeam: teamOf(taker), trickPts: outcome.teamPoints, tricks: outcome.teamTricks, beloteTeam });
    return result.gained[team] - result.gained[1 - team];
}

// 配った手札のうち、切り札の K と Q を両方持つ席の組（なければ null）。known：もう言った人の { seat, stage }
export function beloteTeamOf(hands, trump, known = null) {
    if (known) return teamOf(known.seat);
    const seat = hands.findIndex(h => h.includes(`K${trump}`) && h.includes(`Q${trump}`));
    return seat >= 0 ? teamOf(seat) : null;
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
    const trump = view.trump;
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
    const force = (seat, card) => {
        if (seat === me || seen.has(card)) return;
        (forced[seat] ??= []).push(card);
        seen.add(card);
    };
    // テイカーは表向きの札を取っている。ベロットを言った人は、切り札の K・Q のもう1枚を持っている
    if (view.upcard && view.taker !== null) force(view.taker, view.upcard);
    if (view.belote?.stage === 1) force(view.belote.seat, view.played.includes(`K${trump}`) ? `Q${trump}` : `K${trump}`);
    const pool = DECK.filter(c => !seen.has(c));
    const need = view.players.map((p, seat) => (seat === me ? 0 : p.count));
    return { me, trump, voids, forced, pool, need };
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
        dealt[me] = view.hand;
        const beloteTeam = beloteTeamOf(dealt, trump, view.belote);
        legal.forEach((card, i) => {
            const hands = dealt.map(h => [...h]);
            hands[me] = view.hand.filter(c => c !== card);
            const trick = [...view.trick.map(t => ({ ...t })), { seat: me, card }];
            const teamTricks = [...view.teamTricks];
            const teamPoints = [...view.teamPoints];
            let turn = (me + 1) % 4;
            if (trick.length === 4) {
                const winner = trickWinner(trick, trump);
                teamTricks[teamOf(winner)]++;
                teamPoints[teamOf(winner)] += trickPoints(trick, trump);
                trick.length = 0;
                turn = winner;
                if (hands[winner].length === 0) {
                    teamPoints[teamOf(winner)] += 10;
                    totals[i] += utility({ teamTricks, teamPoints }, view.taker, beloteTeam, myTeam);
                    return;
                }
            }
            const outcome = playOut({ hands, trump, taker: view.taker, trick, turn, teamTricks, teamPoints });
            totals[i] += utility(outcome, view.taker, beloteTeam, myTeam);
        });
    }
    // 平均が同じなら、価値の低い札を出す
    let best = 0;
    legal.forEach((card, i) => {
        if (totals[i] > totals[best] + 1e-9 || (Math.abs(totals[i] - totals[best]) <= 1e-9 && cardValue(card, trump) < cardValue(legal[best], trump))) best = i;
    });
    return legal[best];
}

// 切り札を trump に決めて自分が取ったときの、自分の組から見た得点の差の平均
// 表向きの札と、残りの札（自分はあと2枚、ほかの人は手札が8枚になるまで）はわからないので、見えていない札から配る
export function searchTake(view, trump, random, samples) {
    const me = view.you;
    const myTeam = teamOf(me);
    const mine = [...view.hand, view.upcard];
    const pool = DECK.filter(c => !mine.includes(c));
    const need = [8, 8, 8, 8];
    const none = [new Set(), new Set(), new Set(), new Set()];
    let total = 0;
    for (let s = 0; s < samples; s++) {
        const hands = dealUnknown(pool, need, none, { [me]: mine }, random);
        const beloteTeam = beloteTeamOf(hands, trump);
        const outcome = playOut({
            hands, trump, taker: me, trick: [], turn: (view.dealer + 1) % 4, teamTricks: [0, 0], teamPoints: [0, 0]
        });
        total += utility(outcome, me, beloteTeam, myTeam);
    }
    return total / samples;
}

export const OTHER_SUITS = (upSuit) => SUITS.filter(s => s !== upSuit);
