/**
 * つよいの読み：見えていない札を、出た札・切らしたスートに合う形で何度も配り直し、
 * 候補（宣言する数・出す札）ごとに、ラウンドの終わりまで打って点を比べる。本当の手札や山の順は使わない。回数で打ち切る
 */

import { SUITS, RANKS, EXACT_BONUS } from './game.js';

// worlds：配り直す回数。rival：ほかの人の点の平均を、自分の点から引く重み。noise：読みの中で、でたらめに出す割合
export const SEARCH = { worlds: 200, rival: 0.7, noise: 0.1 };

// 札は 0〜51 の番号（スート × 13 ＋ ランク）
const toId = (card) => SUITS.indexOf(card[1]) * 13 + RANKS.indexOf(card[0]);
const toCard = (c) => RANKS[c % 13] + SUITS[(c / 13) | 0];
const suit = (c) => (c / 13) | 0;
const beats = (a, b, trump) => (suit(a) === suit(b) ? a > b : suit(a) === trump);

// 読みの中の打ち方。need：あと取りたい数
function policy(s, random) {
    const hand = s.hands[s.turn];
    let legal = hand;
    if (s.trick.length) {
        const follow = hand.filter(c => suit(c) === suit(s.trick[0]));
        if (follow.length) legal = follow;
    }
    if (legal.length === 1) return legal[0];
    if (random() < SEARCH.noise) return legal[Math.floor(random() * legal.length)];
    const { trump } = s;
    const need = s.bids[s.turn] - s.tricks[s.turn];
    const strength = (c) => (c % 13) + (suit(c) === trump ? 13 : 0);
    const low = (list) => list.reduce((a, b) => (strength(b) < strength(a) ? b : a));
    const high = (list) => list.reduce((a, b) => (strength(b) > strength(a) ? b : a));
    if (!s.trick.length) {
        if (need > 0) {
            const aces = legal.filter(c => suit(c) !== trump && c % 13 >= 11);
            if (aces.length) return high(aces);
            const trumps = legal.filter(c => suit(c) === trump && c % 13 >= 9);
            if (trumps.length) return high(trumps);
        }
        return low(legal);
    }
    const best = s.trick.reduce((a, b) => (beats(b, a, trump) ? b : a));
    const last = s.trick.length === s.hands.length - 1;
    const win = legal.filter(c => beats(c, best, trump));
    const lose = legal.filter(c => !beats(c, best, trump));
    if (need > 0) {
        if (!win.length) return low(lose);
        if (last) return low(win);
        const top = high(win);
        return suit(top) === trump ? low(win) : top;
    }
    if (lose.length) return high(lose);
    return last ? high(win) : low(win);
}

function put(s, card) {
    const n = s.hands.length;
    const hand = s.hands[s.turn];
    hand.splice(hand.indexOf(card), 1);
    s.trick.push(card);
    if (s.trick.length < n) {
        s.turn = (s.turn + 1) % n;
        return;
    }
    let best = 0;
    for (let i = 1; i < n; i++) if (beats(s.trick[i], s.trick[best], s.trump)) best = i;
    s.lead = (s.lead + best) % n;
    s.turn = s.lead;
    s.tricks[s.turn]++;
    s.trick.length = 0;
}

const points = (bid, tricks) => (bid === tricks ? EXACT_BONUS + tricks : 0);

const shuffled = (cards, random) => {
    const list = cards.slice();
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
};

// このラウンドで出た札と、切らしたと分かったスート
function history(view) {
    const n = view.players.length;
    const plays = [...view.plays];
    view.trick.forEach(t => { if (!plays.some(p => p.card === t.card)) plays.push(t); });
    const voids = Array.from({ length: n }, () => new Set());
    for (let i = 0; i < plays.length; i += n) {
        const group = plays.slice(i, i + n);
        const led = group[0].card[1];
        group.forEach(p => { if (p.card[1] !== led) voids[p.seat].add(SUITS.indexOf(led)); });
    }
    return { plays, voids };
}

/**
 * moves：宣言の番は数の並び、出す番は札の並び。いちばん点の見込みが高いものを返す
 * guess(seat, cards)：まだ宣言していない人が、cards の手札なら宣言しそうな数
 */
export function searchMove(view, moves, guess, random) {
    const me = view.you;
    const n = view.players.length;
    const bidding = view.phase === 'bid';
    const { plays, voids } = history(view);
    const seen = new Set([...view.hand, view.trumpCard, ...plays.map(p => p.card)].map(toId));
    const unseen = [];
    for (let c = 0; c < 52; c++) if (!seen.has(c)) unseen.push(c);
    // 切らしたスートの多い人から配る
    const order = view.players.map((_, seat) => seat).filter(seat => seat !== me).sort((a, b) => voids[b].size - voids[a].size);
    let state = Math.floor(random() * 4294967296) >>> 0 || 1;
    const next = () => { // xorshift（同じ random なら同じ手になる）
        state ^= state << 13;
        state >>>= 0;
        state ^= state >>> 17;
        state ^= state << 5;
        state >>>= 0;
        return state / 4294967296;
    };
    const lead = view.trick.length ? view.trick[0].seat : me;
    const first = view.round % n; // 親の左隣（親は (round - 1) % 人数）
    const total = moves.map(() => 0);
    for (let w = 0; w < SEARCH.worlds; w++) {
        const pool = shuffled(unseen, next);
        const hands = view.players.map(() => []);
        hands[me] = view.hand.map(toId);
        for (const seat of order) {
            const { count } = view.players[seat];
            for (let i = pool.length - 1; i >= 0 && hands[seat].length < count; i--) {
                if (!voids[seat].has(suit(pool[i]))) hands[seat].push(pool.splice(i, 1)[0]);
            }
            while (hands[seat].length < count && pool.length) hands[seat].push(pool.pop());
        }
        const bids = view.players.map(p => p.bid);
        for (const seat of order) {
            if (bids[seat] !== null) continue;
            const played = plays.filter(p => p.seat === seat).map(p => p.card);
            const estimate = guess(seat, hands[seat].map(toCard).concat(played));
            bids[seat] = Math.max(0, Math.min(view.handSize, Math.round(estimate + next() - 0.5)));
        }
        const seed = Math.floor(next() * 4294967296) >>> 0;
        moves.forEach((move, m) => {
            const s = { hands: hands.map(h => h.slice()), bids: bids.slice(), tricks: view.players.map(p => p.tricks), trick: view.trick.map(t => toId(t.card)), turn: me, lead, trump: SUITS.indexOf(view.trump) };
            let x = seed || 1; // どの候補も、同じ乱数で打って比べる
            const rng = () => {
                x ^= x << 13;
                x >>>= 0;
                x ^= x >>> 17;
                x ^= x << 5;
                x >>>= 0;
                return x / 4294967296;
            };
            if (bidding) {
                s.bids[me] = move;
                s.turn = first;
                s.lead = first;
            } else put(s, toId(move));
            while (s.hands[s.turn].length) put(s, policy(s, rng));
            let others = 0;
            for (let seat = 0; seat < n; seat++) if (seat !== me) others += points(s.bids[seat], s.tricks[seat]);
            total[m] += points(s.bids[me], s.tricks[me]) - SEARCH.rival * others / (n - 1);
        });
    }
    let best = 0;
    total.forEach((value, i) => { if (value > total[best]) best = i; });
    return moves[best];
}
