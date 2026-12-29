/**
 * つよいの読み：見えていない札を何度も配り直し、候補の手ごとに、回の終わりまで打って比べる。
 * ほかの人の本当の手札・山の並びは使わない。回数で打ち切る。
 * 読みの中では、役の元になる札をビットで持ち、点を速く数える
 */

import { DECK, kindOf, monthOf } from './cards.js';
import { HIKARI, RAIN, INOSHIKACHO, AKATAN, AOTAN, HANAMI, TSUKIMI, COUNT_NEED, finalPoints } from './yaku.js';

// 役に使う札のビット：0〜4 光、5〜7 猪鹿蝶、8〜10 赤短、11〜13 青短、14 幕、15 月、16 盃
const FLAG = DECK.map(() => 0);
[HIKARI, INOSHIKACHO, AKATAN, AOTAN].reduce((bit, cards) => {
    cards.forEach((card, i) => { FLAG[card] |= 1 << bit + i; });
    return bit + cards.length;
}, 0);
FLAG[HANAMI[0]] |= 1 << 14;
FLAG[TSUKIMI[0]] |= 1 << 15;
FLAG[HANAMI[1]] |= 1 << 16;
const RAIN_BIT = 1 << HIKARI.indexOf(RAIN);
const KIND = DECK.map(card => ['hikari', 'tane', 'tan', 'kasu'].indexOf(kindOf(card)));
const MONTH = DECK.map(monthOf);
// 読みの中で、取る・置くを選ぶときの札の値打ち
const WORTH = DECK.map(card => [4, 2, 2, 1][KIND[card]] + (FLAG[card] ? 1 : 0));

const emptyPile = () => ({ flags: 0, tane: 0, tan: 0, kasu: 0 });
const copyPile = (p) => ({ flags: p.flags, tane: p.tane, tan: p.tan, kasu: p.kasu });

function add(pile, card) {
    pile.flags |= FLAG[card];
    const kind = KIND[card];
    if (kind === 1) pile.tane++;
    else if (kind === 2) pile.tan++;
    else if (kind === 3) pile.kasu++;
}

export function pointsOf(pile) {
    const f = pile.flags;
    let lights = 0;
    for (let i = 0; i < 5; i++) lights += f >> i & 1;
    let total = 0;
    if (lights === 5) total = 10;
    else if (lights === 4) total = f & RAIN_BIT ? 7 : 8;
    else if (lights === 3 && !(f & RAIN_BIT)) total = 5;
    if ((f >> 5 & 7) === 7) total += 5;
    if ((f >> 8 & 7) === 7) total += 5;
    if ((f >> 11 & 7) === 7) total += 5;
    if (f >> 16 & 1) total += (f >> 14 & 1) * 5 + (f >> 15 & 1) * 5;
    if (pile.tane >= COUNT_NEED.tane) total += pile.tane - COUNT_NEED.tane + 1;
    if (pile.tan >= COUNT_NEED.tan) total += pile.tan - COUNT_NEED.tan + 1;
    if (pile.kasu >= COUNT_NEED.kasu) total += pile.kasu - COUNT_NEED.kasu + 1;
    return total;
}

// card を場に合わせる。同じ月が2枚なら target（なければ値打ちの大きい方）を取る
function capture(s, seat, card, target) {
    const field = s.field;
    const month = MONTH[card];
    let a = -1;
    let b = -1;
    let c = -1;
    for (let i = 0; i < field.length; i++) {
        if (MONTH[field[i]] !== month) continue;
        if (a < 0) a = i;
        else if (b < 0) b = i;
        else c = i;
    }
    if (a < 0) { field.push(card); return; }
    const pile = s.piles[seat];
    add(pile, card);
    if (b >= 0 && c < 0) {
        const pick = target === null ? (WORTH[field[a]] >= WORTH[field[b]] ? a : b) : field[a] === target ? a : b;
        add(pile, field[pick]);
        field.splice(pick, 1);
        return;
    }
    for (const i of [c, b, a]) {
        if (i < 0) continue;
        add(pile, field[i]);
        field.splice(i, 1);
    }
}

function finish(s, seat) {
    if (seat >= 0) {
        s.winner = seat;
        s.points = finalPoints(pointsOf(s.piles[seat]), s.koi.some((k, p) => p !== seat && k > 0)).points;
    }
    s.over = true;
}

function pass(s, seat) {
    const next = (seat + 1) % s.hands.length;
    if (!s.hands[next].length) finish(s, -1);
    else s.turn = next;
}

// 手番の終わり。役が増えていたら、すぐ上がる（読みの中では続けない。そのほうが前のつよいに強かった）
function after(s, seat) {
    if (pointsOf(s.piles[seat]) <= s.baseline[seat]) pass(s, seat);
    else finish(s, seat);
}

function draw(s, seat) {
    capture(s, seat, s.stock[s.next++], null);
    after(s, seat);
}

// 読みの中の1手番
function turn(s, random, options) {
    const seat = s.turn;
    const hand = s.hands[seat];
    let at = 0;
    let target = null;
    let best = -Infinity;
    for (let i = 0; i < hand.length; i++) {
        const card = hand[i];
        const month = MONTH[card];
        let count = 0;
        let sum = 0;
        let top = -1;
        for (const other of s.field) {
            if (MONTH[other] !== month) continue;
            count++;
            sum += WORTH[other];
            if (top < 0 || WORTH[other] > WORTH[top]) top = other;
        }
        const score = random() * options.noise + (count === 0 ? -WORTH[card] : WORTH[card] + (count === 2 ? WORTH[top] : sum) + 2);
        if (score > best) {
            best = score;
            at = i;
            target = count === 2 ? top : null;
        }
    }
    const card = hand[at];
    hand[at] = hand[hand.length - 1];
    hand.pop();
    capture(s, seat, card, target);
    draw(s, seat);
}

// 回の結果の、me にとっての値打ち
function outcome(s, view, options) {
    const me = view.you;
    let result = 0;
    if (s.winner >= 0) result = s.winner === me ? s.points : -s.points * options.against;
    if (view.round >= view.rounds) {
        const mine = view.players[me].score + (s.winner === me ? s.points : 0);
        let top = 0;
        for (let p = 0; p < view.players.length; p++) {
            if (p !== me) top = Math.max(top, view.players[p].score + (s.winner === p ? s.points : 0));
        }
        if (mine > top) result += options.win;
        else if (mine === top) result += options.win / 2;
    }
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
    const moves = view.legal;
    const captured = view.players.map(p => p.captured);
    const known = new Set([...view.hand, ...view.field, ...captured.flat()]);
    if (view.pending) known.add(view.pending.card);
    const unseen = DECK.filter(card => !known.has(card));
    const piles = captured.map(list => {
        const pile = emptyPile();
        list.forEach(card => add(pile, card));
        return pile;
    });
    // 最後に続けたときの点は、ビューにはない。今の役の点を使う（今の番の人は、この手で増えたかを見るので、続けていなければ0）
    const baseline = view.players.map((p, seat) => (p.koi > 0 || seat !== me ? pointsOf(piles[seat]) : 0));
    // 自分の番の始まりで役があるのは、前に続けたときだけ
    baseline[me] = view.phase === 'koi' ? pointsOf(piles[me]) : baseline[me];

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
        const hands = view.players.map((p, seat) => (seat === me ? view.hand : pool.slice(at, at += p.handCount)));
        const stock = pool.slice(at, at + view.stockCount);
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                hands: hands.map(h => h.slice()), field: view.field.slice(), stock, next: 0, piles: piles.map(copyPile),
                baseline: baseline.slice(), koi: view.players.map(p => p.koi), turn: me, winner: -1, points: 0, over: false
            };
            const move = moves[m];
            if (move.type === 'play') {
                s.hands[me].splice(s.hands[me].indexOf(move.card), 1);
                capture(s, me, move.card, move.target);
                draw(s, me);
            } else if (move.type === 'pick') {
                capture(s, me, view.pending.card, move.target);
                after(s, me);
            } else if (move.call) {
                s.koi[me]++;
                pass(s, me);
            } else finish(s, me);
            while (!s.over) turn(s, rng, options);
            total[m] += outcome(s, view, options);
        }
    }
    return ranked(worlds)[0];
}
