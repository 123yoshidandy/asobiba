/**
 * つよいの読み：見えていない札（ほかの人の手札と山札）を、持っていないと分かっている札をよけて何度も配り直し、
 * 出せる札ごとに、ラウンドの終わりまで打って比べる。本当の手札や山札は使わない。回数で打ち切る。札は番号（スート×13＋数字）で持つ
 */

import { DECK, SUITS, RANKS, pointsOf } from './game.js';

const id = (card) => SUITS.indexOf(card[1]) * 13 + RANKS.indexOf(card[0]);
const SUIT = Uint8Array.from({ length: 52 }, (_, c) => (c / 13) | 0);
const RANK = Uint8Array.from({ length: 52 }, (_, c) => c % 13);
const POINTS = Uint8Array.from({ length: 52 }, (_, c) => pointsOf(RANKS[c % 13] + 'C'));

function shuffleWith(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

const fits = (c, lead) => SUIT[c] === SUIT[lead] || RANK[c] === RANK[lead];

function takeAt(hand, i) {
    const card = hand[i];
    hand[i] = hand[hand.length - 1];
    hand.pop();
    return card;
}

// 読みの中の打ち方：始めるときは一番長いスートの一番高い札、続けるときは点数の高い札。noise の割合はでたらめ
function policy(hand, lead, random, noise) {
    const any = random() < noise;
    let best = -1;
    let score = -1;
    let seen = 0;
    let length = null;
    if (lead < 0 && !any) {
        length = [0, 0, 0, 0];
        for (const c of hand) length[SUIT[c]]++;
    }
    for (let i = 0; i < hand.length; i++) {
        const c = hand[i];
        if (lead >= 0 && !fits(c, lead)) continue;
        if (any) {
            if (random() * ++seen < 1) best = i;
            continue;
        }
        const s = lead < 0 ? length[SUIT[c]] * 100 + RANK[c] : POINTS[c] * 20 + RANK[c];
        if (s > score) { score = s; best = i; }
    }
    return best;
}

// 札を出して、次の番へ。上がったら s.out に席を入れる
function play(s, card) {
    const seat = s.turn;
    if (!s.hands[seat].length) s.out = seat;
    if (s.lead < 0) {
        s.lead = card;
        s.top = card;
        s.topSeat = seat;
    } else if (SUIT[card] === SUIT[s.lead] && RANK[card] > RANK[s.top]) {
        s.top = card;
        s.topSeat = seat;
    }
    if (s.out < 0) advance(s);
}

function advance(s) {
    if (++s.acted >= s.hands.length) {
        s.turn = s.topSeat;
        s.lead = -1;
        s.acted = 0;
    } else s.turn = (s.turn + 1) % s.hands.length;
}

function step(s, random, noise) {
    const hand = s.hands[s.turn];
    let at = policy(hand, s.lead, random, noise);
    while (at < 0 && s.stock.length) {
        const card = s.stock.pop();
        hand.push(card);
        if (fits(card, s.lead)) at = hand.length - 1;
    }
    if (at < 0) advance(s);
    else play(s, takeAt(hand, at));
}

// 値打ち：ラウンドで増える失点の差と、上がり。目標に届いて終わるなら、勝ち負けを重く見る
function outcome(s, me, scores, target, options) {
    const added = s.hands.map(hand => hand.reduce((sum, c) => sum + POINTS[c], 0));
    let others = 0;
    let rival = Infinity;
    let over = false;
    for (let p = 0; p < s.hands.length; p++) {
        const total = scores[p] + added[p];
        if (total >= target) over = true;
        if (p === me) continue;
        others += added[p];
        rival = Math.min(rival, total);
    }
    let value = others / (s.hands.length - 1) - added[me] + (s.out === me ? options.out : 0);
    if (over) {
        const mine = scores[me] + added[me];
        value += options.win * (mine < rival ? 1 : mine === rival ? 0 : -1);
    }
    return value;
}

// 持っていないと分かっている札をよけて、手札を配る。足りなければ、残りから足す
function deal(view, unseen, random) {
    const pool = shuffleWith([...unseen], random);
    const hands = view.players.map(() => []);
    for (const p of view.players) {
        if (p.id === view.you) continue;
        const suits = p.lacks.suits.map(x => SUITS.indexOf(x));
        const ranks = p.lacks.ranks.map(x => RANKS.indexOf(x));
        const hand = hands[p.id];
        for (let i = pool.length - 1; i >= 0 && hand.length < p.count; i--) {
            if (!suits.includes(SUIT[pool[i]]) && !ranks.includes(RANK[pool[i]])) hand.push(...pool.splice(i, 1));
        }
        while (hand.length < p.count && pool.length) hand.push(pool.pop());
    }
    return { hands, stock: pool.slice(0, view.drawCount) };
}

/**
 * candidates：出せる札。それぞれの値打ちの平均に priors を足し、いちばん高い札を返す。
 * 回数の first の割合を全部の候補に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, candidates, priors, random, options) {
    const me = view.you;
    const count = view.players.length;
    const seen = new Set([...view.hand, ...view.played]);
    const unseen = DECK.filter(c => !seen.has(c)).map(id);
    const mine = view.hand.map(id);
    const scores = view.players.map(p => p.score);
    const lead = view.trick.length ? id(view.trick[0].card) : -1;
    let top = lead;
    let topSeat = view.leader;
    for (const t of view.trick) {
        const c = id(t.card);
        if (SUIT[c] === SUIT[lead] && RANK[c] >= RANK[top]) { top = c; topSeat = t.seat; }
    }
    const acted = (me - view.leader + count) % count;

    let alive = candidates.map((_, m) => m);
    const first = Math.max(1, Math.ceil(options.rollouts * options.first / candidates.length));
    const keepers = Math.min(options.keepers, candidates.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = candidates.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * priors[b] - total[a] - n * priors[a]);
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const { hands, stock } = deal(view, unseen, random);
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                hands: hands.map((h, seat) => (seat === me ? [...mine] : [...h])), stock: [...stock],
                turn: me, lead, top, topSeat, acted, out: -1
            };
            const card = id(candidates[m]);
            takeAt(s.hands[me], s.hands[me].indexOf(card));
            play(s, card);
            for (let i = 0; i < options.steps && s.out < 0; i++) step(s, rng, options.noise);
            total[m] += outcome(s, me, scores, view.target, options);
        }
    }
    return candidates[ranked(worlds)[0]];
}
