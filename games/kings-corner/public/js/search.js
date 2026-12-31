/**
 * つよいの読み：見えていない札を何度も配り直し、番の終わり方の候補ごとに、回の終わりまで打って比べる。
 * ほかの人の本当の手札・山札の並びは使わない。回数で打ち切る。
 * 札は 0〜51 の番号（13で割った商がスート、余りが数字）。列は、土台と一番小さい札だけを持つ（置けるかはそれで決まる）
 */

import { DECK } from './game.js';

const INDEX = new Map(DECK.map((card, i) => [card, i]));
const RANK = DECK.map((_, i) => i % 13);
const RED = DECK.map((_, i) => (i / 13 | 0) & 1);      // SUITS は黒・赤の順に交互
const KING = 12;

function take(hand, i) {
    hand[i] = hand[hand.length - 1];
    hand.pop();
}

// 札の組（数字と色）。置けるかはこの組で決まる
const KEY = Int8Array.from(DECK, (_, i) => RANK[i] * 2 + RED[i]);
const KING_KEYS = 3 << (KING * 2);
const UNDER = Int32Array.from(DECK, (_, i) => (RANK[i] > 0 ? 1 << ((RANK[i] - 1) * 2 + 1 - RED[i]) : 0));   // この札の下に置ける組
const counts = new Int8Array(26);   // 手札の組ごとの枚数（使い回す）

// いま手札から置ける札の組（ビット）
function openKeys(base, top) {
    let open = 0;
    for (let k = 0; k < 8; k++) if (top[k] >= 0) open |= UNDER[top[k]];
    for (let k = 4; k < 8; k++) if (base[k] < 0) open |= KING_KEYS;
    return open;
}

// 出せる札とつなげられる列を、できなくなるまで使う。出した（つなげた）回数を返す
function playAll(s, hand, random, options) {
    const { base, top } = s;
    let done = 0;
    for (;;) {
        let moved = false;
        // 列をつなげる（辺が空くので、先に行う）
        for (let from = 0; from < 4; from++) {
            if (base[from] < 0) continue;
            const under = base[from];
            for (let to = 0; to < 8; to++) {
                if (to === from || top[to] < 0 || (UNDER[top[to]] >>> KEY[under] & 1) === 0) continue;
                top[to] = top[from];
                base[from] = top[from] = -1;
                moved = true;
                done++;
                break;
            }
        }
        // 続けて置く・K を角へ
        let open = openKeys(base, top);
        for (let i = 0; i < hand.length; i++) {
            const card = hand[i];
            const key = KEY[card];
            if ((open >>> key & 1) === 0) continue;
            let slot = -1;
            if (RANK[card] === KING) {
                for (let k = 4; k < 8 && slot < 0; k++) if (base[k] < 0) slot = k;
            } else {
                for (let k = 0; k < 8 && slot < 0; k++) if (top[k] >= 0 && (UNDER[top[k]] >>> key & 1)) slot = k;
            }
            if (base[slot] < 0) base[slot] = card;
            top[slot] = card;
            open = openKeys(base, top);
            take(hand, i--);
            moved = true;
            done++;
        }
        if (moved) continue;
        // 空いた辺には、大きい札を置く（続きを持っている札を高く見る）
        let slot = -1;
        for (let k = 0; k < 4 && slot < 0; k++) if (base[k] < 0) slot = k;
        if (slot < 0 || random() < options.hold) return done;
        counts.fill(0);
        for (let i = 0; i < hand.length; i++) counts[KEY[hand[i]]]++;
        let best = -1;
        let score = -Infinity;
        for (let i = 0; i < hand.length; i++) {
            const card = hand[i];
            const rank = RANK[card];
            if (rank === KING) continue;
            let value = rank + random() * options.noise;
            // この札の上に置ける札（1つ下の数字で、色違い）の枚数だけ足す
            if (rank > 0) for (let n = counts[(rank - 1) * 2 + 1 - RED[card]]; n > 0; n--) value += options.follow;
            if (value > score) { score = value; best = i; }
        }
        if (best < 0) return done;
        base[slot] = top[slot] = hand[best];
        take(hand, best);
        done++;
    }
}

const points = (hand) => {
    let sum = 0;
    for (const card of hand) sum += RANK[card] + 1;
    return sum;
};

// 回の終わりの、me にとっての値打ち
function outcome(s, view, winner, options) {
    const me = view.you;
    const count = s.hands.length;
    const left = s.hands.map(points);
    if (winner < 0) {
        const best = Math.min(...left);
        winner = left.indexOf(best) === left.lastIndexOf(best) ? left.indexOf(best) : -1;
    }
    let gain = 0;
    if (winner >= 0) for (const value of left) gain += value - left[winner];
    let result = winner === me ? gain : -gain * options.against;
    // 自分の残りの点も、少ないほどよい
    result -= left[me] * options.rest;
    if (view.round >= view.rounds) {
        const mine = view.scores[me] + (winner === me ? gain : 0);
        let top = 0;
        for (let p = 0; p < count; p++) if (p !== me) top = Math.max(top, view.scores[p] + (winner === p ? gain : 0));
        if (mine > top) result += options.win;
        else if (mine === top) result += options.win / 2;
    }
    return result;
}

// me が番を終えたところから、回の終わりまで打つ
function rollout(s, view, random, options) {
    const count = s.hands.length;
    let seat = view.you;
    let idle = s.acted ? 0 : s.idle;
    for (let turn = 0; turn < 200; turn++) {
        if (s.next >= s.deck.length && idle >= count) break;
        seat = (seat + 1) % count;
        const hand = s.hands[seat];
        if (s.next < s.deck.length) hand.push(s.deck[s.next++]);
        const done = playAll(s, hand, random, options);
        if (!hand.length) return outcome(s, view, seat, options);
        idle = done ? 0 : idle + 1;
    }
    return outcome(s, view, -1, options);
}

function shuffle(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

/**
 * ends：番の終わり方の候補 [{ piles, hand, acted }]。値打ちの平均に priors を足した値がいちばん高い候補の位置を返す。
 * 回数の first の割合を全部の候補に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, ends, priors, random, options) {
    const me = view.you;
    const known = new Set([...view.hand, ...view.piles.flat()]);
    const unseen = DECK.filter(card => !known.has(card)).map(card => INDEX.get(card));
    const tables = ends.map(end => ({
        base: end.piles.map(p => (p.length ? INDEX.get(p[0]) : -1)),
        top: end.piles.map(p => (p.length ? INDEX.get(p[p.length - 1]) : -1)),
        hand: end.hand.map(card => INDEX.get(card))
    }));

    let alive = ends.map((_, m) => m);
    const first = Math.max(1, Math.ceil(options.rollouts * options.first / ends.length));
    const keepers = Math.min(options.keepers, ends.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = ends.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * priors[b] - total[a] - n * priors[a]);
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const pool = shuffle([...unseen], random);
        let at = 0;
        const hands = view.players.map((p, seat) => (seat === me ? null : pool.slice(at, at += p.count)));
        const deck = pool.slice(at, at + view.deckCount);
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const table = tables[m];
            const s = {
                base: table.base.slice(), top: table.top.slice(), hands: hands.map(h => (h ?? table.hand).slice()),
                deck, next: 0, acted: ends[m].acted, idle: view.idle ?? 0
            };
            if (!s.acted) s.idle += 1;
            total[m] += rollout(s, view, rng, options);
        }
    }
    return ranked(worlds)[0];
}
