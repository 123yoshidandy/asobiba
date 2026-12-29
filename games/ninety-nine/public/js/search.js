/**
 * つよいの読み：見えていない札（ほかの人の手札と山札）を何度も配り直し、出し方ごとに、最後の1人になるまで打って比べる。
 * 本当の手札や山札は使わない。回数で打ち切る。出し方には数字だけが関わるので、札は数字（RANKS の位置）で持つ
 */

import { RANKS, SUITS, LIMIT, HAND_SIZE, rankOf } from './game.js';

const toRank = (card) => RANKS.indexOf(rankOf(card));
const NINE = RANKS.indexOf('9');
const FOUR = RANKS.indexOf('4');
const TEN = RANKS.indexOf('T');
const KING = RANKS.indexOf('K');
const ACE = 0;
const trump = (r) => r === KING || r === NINE || r === FOUR;

// total のときに r を出して足せる数のうち大きい方（出せなければ null）。small なら小さい方
function deltaOf(r, total, small) {
    if (r === KING) return LIMIT - total;
    if (r === NINE || r === FOUR) return 0;
    if (r === ACE) return total + 1 > LIMIT ? null : small || total + 11 > LIMIT ? 1 : 11;
    if (r === TEN) return total >= 10 && (small || total + 10 > LIMIT) ? -10 : total + 10 <= LIMIT ? 10 : null;
    const add = r >= TEN ? 10 : r + 1;
    return total + add > LIMIT ? null : add;
}

function shuffleWith(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

function nextAlive(s, seat) {
    const count = s.hands.length;
    for (let i = 1; i <= count; i++) {
        const next = (seat + s.dir * i + count * i) % count;
        if (s.alive[next]) return next;
    }
    return seat;
}

// 出して、1枚引いて、次の番へ
function play(s, at, delta, random) {
    const hand = s.hands[s.turn];
    const r = hand[at];
    hand[at] = hand[hand.length - 1];
    hand.pop();
    s.total += delta;
    if (r === FOUR) s.dir = -s.dir;
    if (!s.deck.length && s.pile.length) {
        s.deck = shuffleWith(s.pile, random);
        s.pile = [];
    }
    s.pile.push(r);
    while (hand.length < HAND_SIZE && s.deck.length) hand.push(s.deck.pop());
    s.turn = nextAlive(s, s.turn);
}

// 読みの中の打ち方：切り札でない札があれば、合計を高くする。なければ切り札。noise の割合はでたらめ
function step(s, random, noise) {
    const hand = s.hands[s.turn];
    const wild = random() < noise;
    let best = -1;
    let bestScore = -Infinity;
    let bestDelta = 0;
    for (let i = 0; i < hand.length; i++) {
        const r = hand[i];
        const delta = deltaOf(r, s.total, false);
        if (delta === null) continue;
        const score = wild ? random() : (trump(r) || r === TEN ? -1000 : 0) + s.total + delta + (r === KING ? -1 : 0) + random();
        if (score > bestScore) { bestScore = score; best = i; bestDelta = delta; }
    }
    if (best >= 0) {
        play(s, best, bestDelta, random);
        return;
    }
    // 出せる札がないので脱落
    s.alive[s.turn] = false;
    s.left--;
    s.pile.push(...hand);
    hand.length = 0;
    s.turn = nextAlive(s, s.turn);
}

/**
 * candidates：[{ card, delta }]。勝つ見込み（負けても、長く残るほど少し加点）に priors を足し、いちばん高い候補の位置を返す。
 * 回数の first の割合を全部の候補に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, candidates, priors, random, options) {
    const me = view.you;
    const count = view.players.length;
    const left = new Array(RANKS.length).fill(SUITS.length);
    for (const card of view.hand) left[toRank(card)]--;
    for (const card of view.discards) left[toRank(card)]--;
    const unseen = left.flatMap((n, r) => Array(Math.max(0, n)).fill(r));
    const mine = view.hand.map(toRank);
    const discards = view.discards.map(toRank);
    const living = view.players.filter(p => p.alive).length;

    let alive = candidates.map((_, m) => m);
    const first = Math.max(1, Math.ceil(options.rollouts * options.first / candidates.length));
    const keepers = Math.min(options.keepers, candidates.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = candidates.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * priors[b] - total[a] - n * priors[a]);
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const pool = shuffleWith([...unseen], random);
        const hands = view.players.map((p, seat) => (seat === me ? mine : pool.splice(0, p.count)));
        const deck = pool.slice(0, view.drawCount);
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                hands: hands.map(h => [...h]), deck: [...deck], pile: [...discards], alive: view.players.map(p => p.alive),
                left: living, total: view.total, dir: view.dir, turn: me
            };
            const { card, delta } = candidates[m];
            play(s, s.hands[me].indexOf(toRank(card)), delta, rng);
            let value = null;
            for (let i = 0; i < options.steps && value === null; i++) {
                step(s, rng, options.noise);
                if (!s.alive[me]) value = options.place * (1 - s.left / count);
                else if (s.left === 1) value = 1;
            }
            total[m] += value ?? 1 / s.left;
        }
    }
    return ranked(worlds)[0];
}
