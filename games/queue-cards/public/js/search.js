/**
 * つよいの読み：見えていない札（ほかの人の手札と山札）を何度も配り直し、候補の手ごとに、終わりまで打って比べる。
 * 本当の手札や山札は使わない。回数で打ち切る
 */

import { DECK, COLORS, VALUES } from './game.js';

const COLOR = Uint8Array.from(DECK, c => Math.floor(c / VALUES));
const VALUE = Uint8Array.from(DECK, c => c % VALUES);

function shuffleWith(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

// 引き取った札は、席ごと色ごとの枚数と数の合計で持つ
function addCard(s, seat, card) {
    const at = seat * COLORS + COLOR[card];
    s.count[at]++;
    s.sum[at] += VALUE[card];
    s.size[seat]++;
}

function majorCount(s, color) {
    let max = 0;
    for (let p = 0; p < s.players; p++) max = Math.max(max, s.count[p * COLORS + color]);
    return max;
}

function scores(s) {
    const out = new Array(s.players).fill(0);
    for (let color = 0; color < COLORS; color++) {
        const max = majorCount(s, color);
        for (let p = 0; p < s.players; p++) {
            const at = p * COLORS + color;
            const n = s.count[at];
            const major = n > 0 && (s.players === 2 ? n >= s.count[(1 - p) * COLORS + color] + 2 : n === max);
            out[p] += major ? n : s.sum[at];
        }
    }
    return out;
}

// 札を出して、引き取る札を列から抜く
function playCard(s, seat, card) {
    const line = s.line;
    const value = VALUE[card];
    const color = COLOR[card];
    const open = line.length - value;
    let kept = 0;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (i < open && (COLOR[c] === color || VALUE[c] <= value)) addCard(s, seat, c);
        else line[kept++] = c;
    }
    line.length = kept;
    line.push(card);
}

// 読みの中の打ち方：引き取る札の重さ（多数を取れそうな色は1枚1点）が小さい札を出す
function policy(s, seat, random, options) {
    const hand = s.hands[seat];
    const line = s.line;
    let best = 0;
    let bestCost = Infinity;
    for (let k = 0; k < hand.length; k++) {
        const value = VALUE[hand[k]];
        const color = COLOR[hand[k]];
        const open = line.length - value;
        let cost = random() * options.noise;
        for (let i = 0; i < open; i++) {
            const c = line[i];
            if (COLOR[c] !== color && VALUE[c] > value) continue;
            const mine = s.count[seat * COLORS + COLOR[c]];
            cost += mine > 0 && mine >= majorCount(s, COLOR[c]) ? 1 : VALUE[c] + options.card;
        }
        if (cost < bestCost) { bestCost = cost; best = k; }
    }
    return best;
}

function turn(s, card) {
    const seat = s.turn;
    const hand = s.hands[seat];
    hand.splice(hand.indexOf(card), 1);
    playCard(s, seat, card);
    if (s.final >= 0) s.final--;
    else {
        if (s.deck.length) hand.push(s.deck.pop());
        let all = true;
        for (let c = 0; c < COLORS; c++) if (!s.count[seat * COLORS + c]) { all = false; break; }
        if (all || !s.deck.length) s.final = s.players;
    }
    s.turn = (seat + 1) % s.players;
}

// 手札から2枚を加える。自分の点と相手の点の平均の差がいちばんよい組
function keep(s, seat) {
    const hand = s.hands[seat];
    let best = null;
    let bestValue = Infinity;
    for (let i = 0; i < hand.length; i++) {
        for (let j = i + 1; j < hand.length; j++) {
            const t = { players: s.players, count: s.count.slice(), sum: s.sum.slice(), size: s.size.slice() };
            addCard(t, seat, hand[i]);
            addCard(t, seat, hand[j]);
            const points = scores(t);
            let others = 0;
            for (let p = 0; p < s.players; p++) if (p !== seat) others += points[p];
            const value = points[seat] - others / (s.players - 1) * 0.35;
            if (value < bestValue) { bestValue = value; best = [hand[i], hand[j]]; }
        }
    }
    return best;
}

// 終わりの値打ち：勝ち（同じ点なら札の少ない人）と、点の差
function outcome(s, me, options) {
    const points = scores(s);
    let min = Infinity;
    let sum = 0;
    let rival = Infinity;
    for (let p = 0; p < s.players; p++) {
        if (p === me) continue;
        sum += points[p];
        min = Math.min(min, points[p]);
        rival = Math.min(rival, points[p] * 1000 + s.size[p]);
    }
    const mine = points[me] * 1000 + s.size[me];
    const win = mine < rival ? 1 : mine === rival ? 0.5 : 0;
    return options.win * win + options.lead * min + (1 - options.lead) * sum / (s.players - 1) - points[me];
}

// 全員が2枚を選ぶ（先に選んだ人の札は見えないので、どの人も引き取った札だけで決める）
function finish(s, me, mine) {
    const picks = s.hands.map((hand, seat) => (seat === me && mine ? mine : s.kept[seat] ?? keep(s, seat)));
    picks.forEach((cards, seat) => cards.forEach(c => addCard(s, seat, c)));
}

/**
 * candidates：出す札（番号）か、加える2枚（配列）。それぞれの値打ちの平均に prior を足し、いちばん高い候補の位置を返す。
 * 回数の first の割合を全部の候補に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, candidates, priors, random, options) {
    const me = view.you;
    const players = view.players.length;
    const seen = new Set([...view.line, ...view.players.flatMap(p => p.taken), ...view.hand]);
    const unseen = DECK.filter(c => !seen.has(c));
    const base = { players, count: new Int16Array(players * COLORS), sum: new Int16Array(players * COLORS), size: new Int16Array(players) };
    view.players.forEach((p, seat) => p.taken.forEach(c => addCard(base, seat, c)));

    let alive = candidates.map((_, m) => m);
    const first = Math.max(1, Math.ceil(options.rollouts * options.first / candidates.length));
    const keepers = Math.min(options.keepers, candidates.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = candidates.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * priors[b] - total[a] - n * priors[a]);
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const pool = shuffleWith([...unseen], random);
        const hands = view.players.map((p, seat) => (seat === me ? view.hand : pool.splice(0, p.handCount)));
        const deck = pool.slice(0, view.deckCount);
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                players, count: base.count.slice(), sum: base.sum.slice(), size: base.size.slice(),
                hands: hands.map(h => [...h]), deck: [...deck], line: [...view.line],
                turn: me, final: view.finalLeft ?? -1, kept: []
            };
            if (view.phase === 'keep') {
                finish(s, me, candidates[m]);
            } else {
                turn(s, candidates[m]);
                while (s.final !== 0) turn(s, s.hands[s.turn][policy(s, s.turn, rng, options)]);
                finish(s, me, null);
            }
            total[m] += outcome(s, me, options);
        }
    }
    return ranked(worlds)[0];
}
