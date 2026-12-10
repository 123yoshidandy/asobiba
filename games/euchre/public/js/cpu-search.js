/**
 * CPU の読み（DOM に依存しない）
 * 見えていない札を、見えている情報（自分の手札・出た札・ついてこなかった人のスート）に合うように配り直して試し（サンプル）、
 * その続きを「基本の出し方」で最後まで進めて、組の得点の平均で手を選ぶ（「つよい」が使う）
 * 乱数は呼び出し側から受け取る（ゲームの乱数は使わない）
 */

import {
    DECK, effSuit, cardPower, cardValue, legalCards, trickWinner, teamOf, partnerOf, handScore, rankIndex
} from './game.js';
import { shuffle } from './random.js';

export const lowestValue = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) < cardValue(a, trump) ? b : a));
export const highestValue = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) > cardValue(a, trump) ? b : a));

// 基本の出し方（「ふつう」の出し方で、読みの続きを進めるときにも使う。見えている札だけで決める）
// ctx：{ legal, trick, trump, seat, maker }
export function basicPlay({ legal, trick, trump, seat, maker }) {
    if (legal.length === 1) return legal[0];
    const mine = teamOf(seat);
    // 始める
    if (trick.length === 0) {
        const trumps = legal.filter(c => effSuit(c, trump) === trump);
        const off = legal.filter(c => effSuit(c, trump) !== trump);
        const offense = teamOf(maker) === mine;
        if (off.length === 0) return highestValue(trumps, trump);
        const hasRight = trumps.includes(`J${trump}`);
        if (trumps.length > 0 && offense && (hasRight || (maker === seat && trumps.length >= 3))) return highestValue(trumps, trump);
        const aces = off.filter(c => c[0] === 'A');
        if (aces.length > 0) return aces[0];
        return lowestValue(off, trump);
    }
    // ついていく
    const led = effSuit(trick[0].card, trump);
    const top = trick.reduce((best, t) => (cardPower(t.card, trump, led) > cardPower(best.card, trump, led) ? t : best));
    if (teamOf(top.seat) === mine) return lowestValue(legal, trump);
    const topPower = cardPower(top.card, trump, led);
    const winners = legal.filter(c => cardPower(c, trump, led) > topPower);
    if (winners.length > 0) return winners.reduce((a, b) => (cardPower(b, trump, led) < cardPower(a, trump, led) ? b : a));
    return lowestValue(legal, trump);
}

// 親が捨てる札の、手早い選び方：切り札とエースは残し、短いスートの低い札から捨てる
export function basicDiscard(hand, trump) {
    const count = (suit) => hand.filter(c => effSuit(c, trump) === suit).length;
    const keep = (card) => {
        const suit = effSuit(card, trump);
        if (suit === trump) return 20 + cardValue(card, trump);
        return rankIndex(card) + (card[0] === 'A' ? 6 : 0) + (count(suit) === 1 ? -2.5 : 0) + count(suit) * 0.3;
    };
    return hand.reduce((a, b) => (keep(b) < keep(a) ? b : a));
}

// ---- 試す ----

// 状態：{ hands, trump, maker, alone, sitOut, trick, turn, teamTricks }。続きを最後まで進めて、組ごとのトリック数を返す
export function playOut(state) {
    const { trump, maker, sitOut } = state;
    const hands = state.hands.map(h => [...h]);
    const active = sitOut === null ? 4 : 3;
    const trick = state.trick.map(t => ({ ...t }));
    const teamTricks = [...state.teamTricks];
    let turn = state.turn;
    for (let guard = 0; guard < 40; guard++) {
        const hand = hands[turn];
        if (hand.length === 0) break;
        const legal = legalCards(hand, trick, trump);
        const card = basicPlay({ legal, trick, trump, seat: turn, maker });
        hand.splice(hand.indexOf(card), 1);
        trick.push({ seat: turn, card });
        if (trick.length < active) {
            turn = (turn + 1) % 4;
            if (turn === sitOut) turn = (turn + 1) % 4;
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

// 組 team から見た、1回の配りの結果（点の差。メーカーの組が取れば＋、ユーカーされれば−）に、トリックの差を少し足したもの
export function utility(teamTricks, { maker, alone }, team) {
    const makerTeam = teamOf(maker);
    const score = handScore(makerTeam, teamTricks[makerTeam], alone);
    const points = score.team === team ? score.points : -score.points;
    return points + 0.03 * (teamTricks[team] - teamTricks[1 - team]);
}

// 見えていない札を、各席に配る。voids：席ごとの「持っていないスート」。forced：席ごとの「持っているとわかっている札」
// need：席ごとの、残りの枚数（自分の席は 0）。余った札は、配られなかった札
export function dealUnknown(pool, need, voids, forced, trump, random) {
    const hands = need.map((_, seat) => [...(forced[seat] ?? [])]);
    const left = need.map((n, seat) => n - hands[seat].length);
    for (const card of shuffle([...pool], random)) {
        const suit = effSuit(card, trump);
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
        const led = effSuit(plays[0].card, trump);
        plays.slice(1).forEach(p => { if (effSuit(p.card, trump) !== led) voids[p.seat].add(led); });
    };
    view.tricksDone.forEach(t => note(t.plays));
    note(view.trick);
    const seen = new Set([...view.hand, ...view.played]);
    const forced = {};
    if (view.upcard) {
        if (view.upState === 'taken' && !seen.has(view.upcard) && view.dealer !== me) forced[view.dealer] = [view.upcard];
        seen.add(view.upcard);
    }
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
    const info = { maker: view.maker, alone: view.alone };
    for (let s = 0; s < samples; s++) {
        const dealt = dealUnknown(know.pool, know.need, know.voids, know.forced, trump, random);
        dealt[me] = view.hand;
        legal.forEach((card, i) => {
            const hands = dealt.map(h => [...h]);
            hands[me] = view.hand.filter(c => c !== card);
            const trick = [...view.trick.map(t => ({ ...t })), { seat: me, card }];
            let teamTricks = [...view.teamTricks];
            let turn;
            if (trick.length === (view.sitOut === null ? 4 : 3)) {
                const winner = trickWinner(trick, trump);
                teamTricks[teamOf(winner)]++;
                trick.length = 0;
                turn = winner;
                if (hands[winner].length === 0) {
                    totals[i] += utility(teamTricks, info, myTeam);
                    return;
                }
            } else {
                turn = (me + 1) % 4;
                if (turn === view.sitOut) turn = (turn + 1) % 4;
            }
            teamTricks = playOut({ hands, trump, maker: view.maker, sitOut: view.sitOut, trick, turn, teamTricks });
            totals[i] += utility(teamTricks, info, myTeam);
        });
    }
    // 平均が同じなら、価値の低い札を出す
    let best = 0;
    legal.forEach((card, i) => {
        if (totals[i] > totals[best] + 1e-9 || (Math.abs(totals[i] - totals[best]) <= 1e-9 && cardValue(card, trump) < cardValue(legal[best], trump))) best = i;
    });
    return legal[best];
}

// 切り札を決めたときの、自分の組から見た点の平均（自分がメーカー）
// hand：自分の手札（5枚）。trump：切り札。upcard：表向きの札。taken：表向きの札を親が取るか
export function searchBid(view, trump, alone, random, samples, taken) {
    const me = view.you;
    const myTeam = teamOf(me);
    const dealer = view.dealer;
    const sitOut = alone ? partnerOf(me) : null;
    const pool = DECK.filter(c => !view.hand.includes(c) && c !== view.upcard);
    const need = [5, 5, 5, 5].map((n, seat) => (seat === me ? 0 : n));
    const info = { maker: me, alone };
    const leader = (() => {
        let seat = (dealer + 1) % 4;
        if (seat === sitOut) seat = (seat + 1) % 4;
        return seat;
    })();
    let total = 0;
    for (let s = 0; s < samples; s++) {
        const dealt = dealUnknown(pool, need, [new Set(), new Set(), new Set(), new Set()], {}, trump, random);
        const hands = dealt.map((h, seat) => (seat === me ? [...view.hand] : h));
        if (taken && sitOut !== dealer) {
            // 親が表向きの札を取り、捨てる
            const picked = [...hands[dealer], view.upcard];
            hands[dealer] = picked.filter(c => c !== basicDiscard(picked, trump));
        }
        if (sitOut !== null) hands[sitOut] = [];
        const teamTricks = playOut({ hands, trump, maker: me, sitOut, trick: [], turn: leader, teamTricks: [0, 0] });
        total += utility(teamTricks, info, myTeam);
    }
    return total / samples;
}

// 親が捨てる札を、読みで選ぶ（ビューは discard の段階のもの）
export function searchDiscard(view, random, samples) {
    const me = view.you;
    const trump = view.trump;
    const myTeam = teamOf(me);
    const hand = view.hand;
    const candidates = [...new Set(hand)];
    const pool = DECK.filter(c => !hand.includes(c));
    const need = view.players.map((p, seat) => (seat === me ? 0 : p.count));
    const info = { maker: view.maker, alone: view.alone };
    const leader = view.sitOut === (view.dealer + 1) % 4 ? (view.dealer + 2) % 4 : (view.dealer + 1) % 4;
    const none = [new Set(), new Set(), new Set(), new Set()];
    const totals = candidates.map(() => 0);
    for (let s = 0; s < samples; s++) {
        const dealt = dealUnknown(pool, need, none, {}, trump, random);
        candidates.forEach((card, i) => {
            const hands = dealt.map(h => [...h]);
            hands[me] = hand.filter(c => c !== card);
            const teamTricks = playOut({ hands, trump, maker: view.maker, sitOut: view.sitOut, trick: [], turn: leader, teamTricks: [0, 0] });
            totals[i] += utility(teamTricks, info, myTeam);
        });
    }
    let best = 0;
    candidates.forEach((card, i) => { if (totals[i] > totals[best] + 1e-9) best = i; });
    return candidates[best];
}
