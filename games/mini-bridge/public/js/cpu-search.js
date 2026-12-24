/**
 * CPU の読み（DOM に依存しない）
 * 見えていない2人の手札を、見えている情報（出た札・ついてこなかったスート・言われた手札の点）に合うように配り直して試し（サンプル）、
 * 続きを「基本の出し方」で最後まで進めて、点の平均がよい手を選ぶ。乱数は呼び出し側から受け取る
 */

import {
    DECK, SUITS, TRUMPS, suitOf, rankIndex, cardPower, cardValue, legalCards, trickWinner, teamOf, pointsOf, contractScore
} from './game.js';
import { shuffle } from './random.js';

const lowest = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) < cardValue(a, trump) ? b : a));
const highest = (cards, trump) => cards.reduce((a, b) => (cardValue(b, trump) > cardValue(a, trump) ? b : a));

// 始めるときの札：切り札が多くて強ければ切り札から。ほかは、エース（長いスートから）、なければ長いスートの一番低い札
export function basicLead(legal, trump) {
    const trumps = legal.filter(c => suitOf(c) === trump);
    const off = legal.filter(c => suitOf(c) !== trump);
    if (off.length === 0) return trumps.some(c => rankIndex(c) >= 11) ? highest(trumps, trump) : lowest(trumps, trump);
    if (trumps.length >= 5 && trumps.some(c => rankIndex(c) >= 11)) return highest(trumps, trump);
    const length = (suit) => off.filter(c => suitOf(c) === suit).length;
    const aces = off.filter(c => c[0] === 'A').sort((a, b) => length(suitOf(b)) - length(suitOf(a)));
    if (aces.length > 0) return aces[0];
    const suit = SUITS.filter(s => s !== trump).reduce((best, s) => (length(s) > length(best) ? s : best));
    return lowest(off.filter(c => suitOf(c) === suit), trump);
}

// 基本の出し方（「ふつう」と、読みの続きを進めるときに使う）。seat は札を出す席
export function basicPlay({ legal, trick, trump, seat }) {
    if (legal.length === 1) return legal[0];
    if (trick.length === 0) return basicLead(legal, trump);
    const led = suitOf(trick[0].card);
    const top = trick.reduce((best, t) => (cardPower(t.card, trump, led) > cardPower(best.card, trump, led) ? t : best));
    if (teamOf(top.seat) === teamOf(seat)) return lowest(legal, trump);
    const topPower = cardPower(top.card, trump, led);
    const winners = legal.filter(c => cardPower(c, trump, led) > topPower);
    if (winners.length > 0) return winners.reduce((a, b) => (cardPower(b, trump, led) < cardPower(a, trump, led) ? b : a));
    return lowest(legal, trump);
}

// 続きを最後まで進めて、組ごとのトリック数を返す
export function playOut({ hands: given, trump, trick: started, turn, teamTricks: taken }) {
    const hands = given.map(h => [...h]);
    const trick = started.map(t => ({ ...t }));
    const teamTricks = [...taken];
    for (let guard = 0; guard < 60; guard++) {
        const hand = hands[turn];
        if (hand.length === 0) break;
        const card = basicPlay({ legal: legalCards(hand, trick), trick, trump, seat: turn });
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
    }
    return teamTricks;
}

// ビューから、見えている手札と、見えていない札の配り方の条件を集める
export function knowledgeOf(view) {
    const me = view.you;
    const known = [null, null, null, null];
    known[me] = view.hand;
    known[view.dummy] = view.dummyHand;
    const voids = [0, 1, 2, 3].map(() => new Set());
    const shown = [0, 0, 0, 0]; // 席ごとの、出した札の点
    const note = (plays) => {
        if (plays.length === 0) return;
        const led = suitOf(plays[0].card);
        plays.forEach(p => {
            shown[p.seat] += pointsOf([p.card]);
            if (suitOf(p.card) !== led) voids[p.seat].add(led);
        });
    };
    (view.tricksDone ?? []).forEach(t => note(t.plays));
    note(view.trick);
    const seen = new Set([...view.played, ...known.flatMap(h => h ?? [])]);
    const unknown = [0, 1, 2, 3].filter(seat => known[seat] === null);
    return {
        me,
        known,
        unknown,
        voids,
        pool: DECK.filter(c => !seen.has(c)),
        need: view.players.map(p => p.count),
        points: view.points.map((p, seat) => p - shown[seat])
    };
}

function dealOnce({ unknown, pool, need, voids }, random) {
    const hands = [[], [], [], []];
    const left = need.map((n, seat) => (unknown.includes(seat) ? n : 0));
    for (const card of shuffle([...pool], random)) {
        const suit = suitOf(card);
        let seats = unknown.filter(seat => left[seat] > 0 && !voids[seat].has(suit));
        if (seats.length === 0) seats = unknown.filter(seat => left[seat] > 0);
        if (seats.length === 0) break;
        let pick = random() * seats.reduce((sum, seat) => sum + left[seat], 0);
        const seat = seats.find(s => (pick -= left[s]) < 0) ?? seats[seats.length - 1];
        hands[seat].push(card);
        left[seat]--;
    }
    return hands;
}

// 全員の手札を1組作る。点が言われた値にいちばん近い配り方を、何回か試して選ぶ
export function sampleHands(know, random) {
    let best = null;
    let bestGap = Infinity;
    for (let i = 0; i < 30 && bestGap > 0; i++) {
        const hands = dealOnce(know, random);
        const gap = know.unknown.reduce((sum, seat) => sum + Math.abs(pointsOf(hands[seat]) - know.points[seat]), 0);
        if (gap < bestGap) {
            best = hands;
            bestGap = gap;
        }
    }
    return best.map((hand, seat) => (know.known[seat] ? [...know.known[seat]] : hand));
}

// 組 team から見た、1回の配りの価値：点の差に、トリックの数を少し足したもの
export function utility(teamTricks, team, declarerTeam, contract) {
    const score = contractScore(contract.trump, contract.level, teamTricks[declarerTeam]);
    const diff = score.declarer - score.defenders;
    return (team === declarerTeam ? diff : -diff) + 4 * (teamTricks[team] - teamTricks[1 - team]);
}

// 出す手を、読みで選ぶ
export function searchPlay(view, random, samples) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    const know = knowledgeOf(view);
    const trump = view.contract.trump;
    const seat = view.turn; // ダミーの番は、ダミーの席
    const team = teamOf(seat);
    const totals = legal.map(() => 0);
    for (let s = 0; s < samples; s++) {
        const dealt = sampleHands(know, random);
        legal.forEach((card, i) => {
            const hands = dealt.map(h => h.filter(c => c !== card));
            const trick = [...view.trick.map(t => ({ ...t })), { seat, card }];
            const teamTricks = [...view.teamTricks];
            let turn = (seat + 1) % 4;
            if (trick.length === 4) {
                turn = trickWinner(trick, trump);
                teamTricks[teamOf(turn)]++;
                trick.length = 0;
            }
            totals[i] += utility(playOut({ hands, trump, trick, turn, teamTricks }), team, teamOf(view.declarer), view.contract);
        });
    }
    let best = 0;
    legal.forEach((card, i) => {
        if (totals[i] > totals[best] + 1e-9 || (Math.abs(totals[i] - totals[best]) <= 1e-9 && cardValue(card, trump) < cardValue(legal[best], trump))) best = i;
    });
    return legal[best];
}

// 宣言を、読みで選ぶ：切り札ごとに最後まで試して、点の平均が最もよい（切り札, 部分点かゲーム）
export function searchContract(view, random, samples) {
    const know = knowledgeOf(view);
    const team = teamOf(view.declarer);
    const lead = (view.declarer + 1) % 4;
    const deals = [];
    for (let s = 0; s < samples; s++) deals.push(sampleHands(know, random));
    let best = null;
    for (const trump of TRUMPS) {
        const tricks = deals.map(hands => playOut({ hands, trump, trick: [], turn: lead, teamTricks: [0, 0] })[team]);
        for (const level of ['part', 'game']) {
            const value = tricks.reduce((sum, n) => {
                const score = contractScore(trump, level, n);
                return sum + score.declarer - score.defenders;
            }, 0) / samples;
            if (!best || value > best.value) best = { trump, level, value };
        }
    }
    return { trump: best.trump, level: best.level };
}
