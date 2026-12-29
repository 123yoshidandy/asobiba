/**
 * つよいの読み：見えていない札（全員の伏せた札と山札）を何度も配り直し、候補の手ごとに、ホールが終わるまで打って比べる。
 * 本当の並びは使わない。回数で打ち切る。札の点と列がそろうかは数字だけで決まるので、数字（RANKS の位置）で持つ
 */

import { RANKS, DECK, GRID_SIZE, rankOf, pointsOf, partnerOf } from './game.js';

const POINTS = RANKS.map(rank => pointsOf(rank + 'S'));
const toRank = (card) => RANKS.indexOf(rankOf(card));
const PARTNER = Array.from({ length: GRID_SIZE }, (_, pos) => partnerOf(pos));

// 読みの中の打ち方が使う、列の点の見当。-1 は伏せた札
const HIDDEN = 5.8;
const SAME = 0.06; // 伏せた札が、相手と同じ数字の見込み
const columnGuess = (a, b) => {
    if (a >= 0 && b >= 0) return a === b ? 0 : POINTS[a] + POINTS[b];
    if (a >= 0) return (1 - SAME) * (POINTS[a] + HIDDEN);
    if (b >= 0) return (1 - SAME) * (POINTS[b] + HIDDEN);
    return 2 * HIDDEN;
};
// 表の数字（または -1）の組から、値を引く表
const COLUMN = new Float64Array(14 * 14);
for (let a = -1; a < 13; a++) for (let b = -1; b < 13; b++) COLUMN[(a + 1) * 14 + b + 1] = columnGuess(a, b);
const column = (a, b) => COLUMN[(a + 1) * 14 + b + 1];

const seen = (p, pos) => (p.up >> pos & 1 ? p.cards[pos] : -1);
const ALL = (1 << GRID_SIZE) - 1;
const guess = (p) => column(seen(p, 0), seen(p, 3)) + column(seen(p, 1), seen(p, 4)) + column(seen(p, 2), seen(p, 5));

// card を置くと最も下がる位置と、その下がり幅
function bestSwap(s, p, card, policy) {
    let best = -Infinity;
    let at = 0;
    const down = ALL & ~p.up;
    const lastDown = down !== 0 && (down & (down - 1)) === 0;
    for (let pos = 0; pos < GRID_SIZE; pos++) {
        const partner = seen(p, PARTNER[pos]);
        let gain = column(seen(p, pos), partner) - column(card, partner);
        // 全部を表にする手は、ほかの人より悪そうなら避ける
        if (lastDown && down >> pos & 1 && s.ender < 0) gain -= policy.end * Math.max(0, guess(p) - gain - othersBest(s, p) + 1);
        if (gain > best) { best = gain; at = pos; }
    }
    s.gain = best;
    return at;
}

function othersBest(s, me) {
    let best = Infinity;
    for (const p of s.players) if (p !== me) best = Math.min(best, guess(p));
    return best;
}

// めくる位置：同じ列の相手が表で、点が高い列を先に
function flipPos(p, random) {
    let best = -100;
    let at = -1;
    let ties = 0;
    for (let pos = 0; pos < GRID_SIZE; pos++) {
        if (p.up >> pos & 1) continue;
        const partner = seen(p, PARTNER[pos]);
        const score = partner < 0 ? 0 : 20 + POINTS[partner];
        if (score > best) { best = score; at = pos; ties = 1; }
        else if (score === best && random() * ++ties < 1) at = pos;
    }
    return at;
}

function swap(s, p, pos, card) {
    s.discards.push(p.cards[pos]);
    p.cards[pos] = card;
    p.up |= 1 << pos;
    finish(s, p);
}

function discard(s, p, card, pos) {
    s.discards.push(card);
    if (pos >= 0) p.up |= 1 << pos;
    finish(s, p);
}

function finish(s, p) {
    if (s.ender < 0 && p.up === ALL) s.ender = s.turn;
    s.turn = (s.turn + 1) % s.players.length;
    if (s.ender === s.turn) s.over = true;
}

function draw(s, random) {
    if (!s.deck.length) {
        const top = s.discards.pop();
        s.deck = shuffleWith(s.discards, random);
        s.discards = [top];
    }
    return s.deck.pop();
}

// 読みの中の1手
function step(s, random, policy) {
    const p = s.players[s.turn];
    const top = s.discards[s.discards.length - 1];
    const takeAt = bestSwap(s, p, top, policy);
    if (s.gain >= policy.take || (!s.deck.length && s.discards.length <= 1)) {
        s.discards.pop();
        swap(s, p, takeAt, top);
        return;
    }
    const card = draw(s, random);
    const pos = bestSwap(s, p, card, policy);
    if (s.gain >= policy.keep || (p.up === ALL && s.gain > 0)) swap(s, p, pos, card);
    else discard(s, p, card, flipPos(p, random));
}

function shuffleWith(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

function score(p) {
    let total = 0;
    for (let c = 0; c < 3; c++) if (p.cards[c] !== p.cards[c + 3]) total += POINTS[p.cards[c]] + POINTS[p.cards[c + 3]];
    return total;
}

// 値打ち：ほかの人の点（最少と平均を lead の割合で混ぜる）から、自分の点を引く
function valueOf(s, me, lead) {
    let min = Infinity;
    let sum = 0;
    let mine = 0;
    s.players.forEach((p, i) => {
        const v = score(p);
        if (i === me) mine = v;
        else { sum += v; min = Math.min(min, v); }
    });
    return lead * min + (1 - lead) * sum / (s.players.length - 1) - mine;
}

/**
 * candidates：{ type: 'swap', pos, card }（手に入れた札を置く。from が 'discard' なら捨て札の一番上を取って置く）か、
 * { type: 'discard' }（手に持つ札を捨ててめくる）か、{ type: 'draw' }（山札から引く）。いちばん値打ちの平均が高い候補を返す。
 * 候補の prior（点の期待値から見たよさ）は、平均に足して比べる。
 * 回数の first の割合を全部の候補に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, candidates, random, policy) {
    const me = view.you;
    const left = Object.fromEntries(RANKS.map(rank => [rank, DECK.length / RANKS.length]));
    const use = (card) => { if (card) left[rankOf(card)]--; };
    view.players.forEach(p => p.grid.forEach(use));
    view.discards.forEach(use);
    use(view.held);
    const unseen = RANKS.flatMap((rank, r) => Array(Math.max(0, left[rank])).fill(r));
    const discards = view.discards.map(toRank);
    const ups = view.players.map(p => p.grid.reduce((mask, card, pos) => (card ? mask | 1 << pos : mask), 0));
    const held = view.held ? toRank(view.held) : -1;
    let alive = candidates.map((_, m) => m);
    const first = Math.max(1, Math.ceil(policy.rollouts * policy.first / candidates.length));
    const keepers = Math.min(policy.keepers, candidates.length);
    const worlds = first + Math.floor(policy.rollouts * (1 - policy.first) / keepers);
    const total = candidates.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * (candidates[b].prior ?? 0) - total[a] - n * (candidates[a].prior ?? 0));
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const pool = shuffleWith([...unseen], random);
        const grids = view.players.map(p => p.grid.map(card => (card ? toRank(card) : pool.pop())));
        const seed = Math.floor(random() * 4294967296) >>> 0;
        alive.forEach(m => {
            const candidate = candidates[m];
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                players: grids.map((cards, i) => ({ cards: [...cards], up: ups[i] })),
                deck: [...pool], discards: [...discards], turn: me,
                ender: view.ender ?? -1, over: false, gain: 0
            };
            const p = s.players[me];
            if (candidate.type === 'draw') {
                const card = draw(s, rng);
                const pos = bestSwap(s, p, card, policy);
                if (s.gain >= policy.keep || (p.up === ALL && s.gain > 0)) swap(s, p, pos, card);
                else discard(s, p, card, flipPos(p, rng));
            } else if (candidate.type === 'take') {
                swap(s, p, candidate.pos, s.discards.pop());
            } else if (candidate.type === 'swap') {
                swap(s, p, candidate.pos, held);
            } else {
                discard(s, p, held, candidate.pos ?? -1);
            }
            for (let i = 0; i < policy.steps && !s.over; i++) step(s, rng, policy);
            total[m] += valueOf(s, me, policy.lead);
        });
    }
    return candidates[ranked(worlds)[0]];
}
