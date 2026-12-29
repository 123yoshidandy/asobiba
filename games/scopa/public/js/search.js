/**
 * つよいの読み：見えていない札を何度も配り直し、候補の手ごとに、ラウンドの終わりまで打って比べる。
 * ほかの人の本当の手札・山札の並びは使わない。回数で打ち切る。
 * 札は 0〜39 の番号（10で割った商がスート、余り＋1が数）で持つ
 */

import { DECK, PRIME_VALUES, teamOf } from './game.js';

const INDEX = new Map(DECK.map((c, i) => [c, i]));
const SEVEN_COIN = INDEX.get('7D');
const value = (c) => c % 10 + 1;
const coin = (c) => c < 10;
const PRIME = DECK.map(c => PRIME_VALUES[c[0]]);
// 読みの中で、取る・置くを選ぶときの札の値打ち
const WORTH = DECK.map((c, i) => (i === SEVEN_COIN ? 8 : 1 + (coin(i) ? 2 : 0) + (PRIME[i] - 10) / 4));

// value の札で取れる組の中で、値打ちがいちばん大きいもの。buffer に入れて枚数を返す（取れなければ 0）
function bestCapture(table, v, out) {
    let single = -1;
    for (let i = 0; i < table.length; i++) if (value(table[i]) === v && (single < 0 || WORTH[table[i]] > WORTH[single])) single = table[i];
    if (single >= 0) { out[0] = single; return 1; }
    const n = table.length;
    let bestMask = 0;
    let bestWorth = 0;
    const walk = (i, left, mask, worth) => {
        if (left === 0) {
            if (worth > bestWorth) { bestWorth = worth; bestMask = mask; }
            return;
        }
        for (let k = i; k < n; k++) {
            const x = value(table[k]);
            // すべて取れる組は、場が空になるぶん高く見る
            if (x <= left) walk(k + 1, left - x, mask | 1 << k, worth + WORTH[table[k]] + 0.5);
        }
    };
    walk(0, v, 0, 0);
    let count = 0;
    for (let k = 0; bestMask >> k; k++) if (bestMask >> k & 1) out[count++] = table[k];
    return count;
}

const buffer = [];

// 読みの中の打ち方：[出す札の位置, 取る札] を返す
function policy(s, random, options) {
    const hand = s.hands[s.turn];
    const table = s.table;
    let total = 0;
    for (const c of table) total += value(c);
    let at = 0;
    let take = null;
    let best = -Infinity;
    for (let i = 0; i < hand.length; i++) {
        const card = hand[i];
        const n = bestCapture(table, value(card), buffer);
        let score = random() * options.noise;
        if (n) {
            score += WORTH[card] + 2;
            let gone = 0;
            for (let k = 0; k < n; k++) { score += WORTH[buffer[k]]; gone += value(buffer[k]); }
            const rest = total - gone;
            if (rest === 0) score += options.sweep;
            else if (rest <= 10) score -= options.open;
        } else {
            score -= WORTH[card];
            if (total + value(card) <= 10) score -= options.open;
        }
        if (score > best) {
            best = score;
            at = i;
            take = n ? buffer.slice(0, n) : null;
        }
    }
    play(s, at, take);
}

function play(s, at, take) {
    const seat = s.turn;
    const hand = s.hands[seat];
    const card = hand[at];
    hand[at] = hand[hand.length - 1];
    hand.pop();
    const last = s.next >= s.deck.length && s.hands.every(h => h.length === 0);
    if (take) {
        const table = s.table;
        for (const c of take) table.splice(table.indexOf(c), 1);
        s.captured[seat].push(card, ...take);
        s.capturer = seat;
        if (!table.length && !last) s.scopes[seat]++;
    } else s.table.push(card);
    s.turn = (seat + 1) % s.hands.length;
    if (!last && s.hands.every(h => h.length === 0)) {
        for (const h of s.hands) for (let k = 0; k < 3 && s.next < s.deck.length; k++) h.push(s.deck[s.next++]);
    }
}

// ラウンドの点を数えて、me の値打ちにする
function outcome(s, view, options) {
    const me = view.you;
    if (s.capturer >= 0) s.captured[s.capturer].push(...s.table);
    const count = s.hands.length;
    const sides = view.scopone ? 2 : count;
    const side = (seat) => (view.scopone ? teamOf(seat) : seat);
    const cards = Array(sides).fill(0);
    const coins = Array(sides).fill(0);
    const points = Array(sides).fill(0);
    const prime = Array.from({ length: sides }, () => [0, 0, 0, 0]);
    let seven = -1;
    for (let p = 0; p < count; p++) {
        const at = side(p);
        points[at] += s.scopes[p];
        for (const c of s.captured[p]) {
            cards[at]++;
            if (coin(c)) coins[at]++;
            if (c === SEVEN_COIN) seven = at;
            const suit = c / 10 | 0;
            if (PRIME[c] > prime[at][suit]) prime[at][suit] = PRIME[c];
        }
    }
    const totals = prime.map(list => (list.every(v => v) ? list[0] + list[1] + list[2] + list[3] : 0));
    for (const list of [cards, coins, totals]) {
        const top = Math.max(...list);
        if (top > 0 && list.indexOf(top) === list.lastIndexOf(top)) points[list.indexOf(top)]++;
    }
    if (seven >= 0) points[seven]++;
    const scores = Array.from({ length: sides }, (_, k) => view.players[k].score + points[k]);
    const mine = side(me);
    let others = 0;
    let top = -Infinity;
    let sum = 0;
    let rival = -Infinity;
    for (let k = 0; k < sides; k++) {
        if (k !== mine) {
            sum += points[k];
            others = Math.max(others, points[k]);
            rival = Math.max(rival, scores[k]);
        }
        top = Math.max(top, scores[k]);
    }
    let result = points[mine] - options.lead * others - (1 - options.lead) * sum / (sides - 1);
    if (top >= view.target && scores[mine] !== rival) result += scores[mine] === top ? options.win : -options.win;
    return result;
}

function shuffle(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

/**
 * view.legal の中で、値打ちの平均に priors を足した値がいちばん高い手の位置を返す。
 * 回数の first の割合を全部の手に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, priors, random, options) {
    const me = view.you;
    const count = view.players.length;
    const moves = view.legal.map(m => ({ card: INDEX.get(m.card), take: m.take.length ? m.take.map(c => INDEX.get(c)) : null }));
    const hand = view.hand.map(c => INDEX.get(c));
    const table = view.table.map(c => INDEX.get(c));
    const captured = view.captured.map(c => INDEX.get(c));
    const known = new Set([...view.hand, ...view.table, ...view.gone]);
    const unseen = DECK.filter(c => !known.has(c)).map(c => INDEX.get(c));
    // ほかの人が取った札：だれの分かは、枚数・コインの枚数・7コインの有無に合うように割り振る
    const own = new Set(view.captured);
    const lost = view.gone.filter(c => !own.has(c)).map(c => INDEX.get(c));

    let alive = moves.map((_, m) => m);
    const first = Math.max(1, Math.ceil(options.rollouts * options.first / moves.length));
    const keepers = Math.min(options.keepers, moves.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = moves.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * priors[b] - total[a] - n * priors[a]);
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const pool = shuffle([...unseen], random);
        let at = 0;
        const hands = view.players.map((p, seat) => (seat === me ? null : pool.slice(at, at += p.count)));
        const deck = pool.slice(at, at + view.deckCount);
        const coins = shuffle(lost.filter(coin), random);
        const plain = shuffle(lost.filter(c => !coin(c)), random);
        const seven = coins.indexOf(SEVEN_COIN);
        if (seven >= 0) coins.splice(seven, 1);
        const piles = view.players.map((p, seat) => {
            if (seat === me) return captured;
            const pile = p.settebello && seven >= 0 ? [SEVEN_COIN] : [];
            pile.push(...coins.splice(0, Math.max(0, p.coins - pile.length)));
            pile.push(...plain.splice(0, Math.max(0, p.cards - pile.length)));
            return pile;
        });
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                hands: hands.map(h => (h ?? hand).slice()), table: table.slice(), deck, next: 0, turn: me,
                captured: piles.map(p => p.slice()), scopes: view.players.map(p => p.scopes),
                capturer: view.lastCapturer ?? -1
            };
            play(s, s.hands[me].indexOf(moves[m].card), moves[m].take);
            for (let i = 0; i < 40 && s.hands[s.turn].length; i++) policy(s, rng, options);
            total[m] += outcome(s, view, options);
        }
    }
    return ranked(worlds)[0];
}
