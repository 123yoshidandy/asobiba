/**
 * つよいの読み：見えない札（相手の手札と山）を何度も配り直し、出し方ごとに回の終わりまで打って比べる。
 * 相手の本当の手札と山札は使わない。回数で打ち切る。
 * 速くするため、場の札は数字ごと・色ごとの枚数と一番の強さだけを持つ
 */

import { colorOf, numberOf, power } from './rules.js';

const POWER = Array.from({ length: 49 }, (_, c) => power(c));
const COLOR = Array.from({ length: 49 }, (_, c) => colorOf(c));
const NUMBER = Array.from({ length: 49 }, (_, c) => numberOf(c) - 1);

// 場の札の数え上げ：0-6 数字ごとの枚数、7-13 数字ごとの一番の強さ、14-20 色ごとの枚数、21-27 色ごとの一番の強さ、
// 28 偶数の枚数、29 偶数の一番、30 4未満の枚数、31 4未満の一番、32 色の数、33 一番の強さ
const SIZE = 34;

function add(t, card) {
    const n = NUMBER[card];
    const c = COLOR[card];
    const p = POWER[card];
    t[n]++;
    if (p > t[7 + n]) t[7 + n] = p;
    if (t[14 + c]++ === 0) t[32]++;
    if (p > t[21 + c]) t[21 + c] = p;
    if (n & 1) { t[28]++; if (p > t[29]) t[29] = p; }
    if (n < 3) { t[30]++; if (p > t[31]) t[31] = p; }
    if (p > t[33]) t[33] = p;
}

// card を足したとして（-1 は足さない）、決まり rule の点
function score(t, rule, card) {
    const n = card < 0 ? -1 : NUMBER[card];
    const c = card < 0 ? -1 : COLOR[card];
    const p = card < 0 ? 0 : POWER[card];
    let best = 0;
    switch (rule) {
        case 0: return 100 + (p > t[33] ? p : t[33]);
        case 1:
        case 2: {
            const base = rule === 1 ? 0 : 14;
            const mine = rule === 1 ? n : c;
            for (let i = 0; i < 7; i++) {
                const count = t[base + i] + (i === mine ? 1 : 0);
                if (!count) continue;
                let top = t[base + 7 + i];
                if (i === mine && p > top) top = p;
                if (count * 100 + top > best) best = count * 100 + top;
            }
            return best;
        }
        case 3:
        case 6: {
            const at = rule === 3 ? 28 : 30;
            const fits = card >= 0 && (rule === 3 ? (n & 1) === 1 : n < 3);
            const count = t[at] + (fits ? 1 : 0);
            return count ? count * 100 + (fits && p > t[at + 1] ? p : t[at + 1]) : 0;
        }
        case 4: return (t[32] + (card >= 0 && !t[14 + c] ? 1 : 0)) * 100 + (p > t[33] ? p : t[33]);
        default: {
            let len = 0;
            let top = 0;
            for (let i = 0; i < 7; i++) {
                if (t[i] || i === n) {
                    len++;
                    if (t[7 + i] > top) top = t[7 + i];
                    if (i === n && p > top) top = p;
                    if (len * 100 + top > best) best = len * 100 + top;
                } else { len = 0; top = 0; }
            }
            return best;
        }
    }
}

const bar = new Array(7);
const known = new Array(7);

// 読みの中の打ち方：1枚で首位になれるなら安いものを、なければ2枚。打てなければ false
function step(s, seat, random, options) {
    const count = s.hands.length;
    const mine = s.tables[seat];
    const hand = s.hands[seat];
    known.fill(false);
    const need = (r) => {
        if (!known[r]) {
            let m = 0;
            for (let q = 0; q < count; q++) {
                if (q === seat || s.out[q]) continue;
                const v = score(s.tables[q], r, -1);
                if (v > m) m = v;
            }
            bar[r] = m;
            known[r] = true;
        }
        return bar[r];
    };
    let best = Infinity;
    let palette = -1;
    let canvas = -1;
    const rule = s.rule;
    for (let i = 0; i < hand.length; i++) {
        const card = hand[i];
        if (score(mine, rule, card) > need(rule)) {
            const value = POWER[card] * options.keep + random() * options.noise;
            if (value < best) { best = value; palette = card; canvas = -1; }
        }
        const color = COLOR[card];
        if (score(mine, color, -1) > need(color)) {
            const value = POWER[card] * options.rule + options.turn + random() * options.noise;
            if (value < best) { best = value; palette = -1; canvas = card; }
        }
    }
    if (best === Infinity) {
        for (let i = 0; i < hand.length; i++) {
            for (let j = 0; j < hand.length; j++) {
                if (i === j) continue;
                const color = COLOR[hand[j]];
                if (score(mine, color, hand[i]) <= need(color)) continue;
                const value = POWER[hand[i]] * options.keep + POWER[hand[j]] * options.rule + random() * options.noise;
                if (value < best) { best = value; palette = hand[i]; canvas = hand[j]; }
            }
        }
        if (best === Infinity) return false;
    }
    apply(s, seat, palette, canvas);
    return true;
}

function apply(s, seat, palette, canvas) {
    if (palette >= 0) add(s.tables[seat], palette);
    if (canvas >= 0) s.rule = COLOR[canvas];
    const hand = s.hands[seat];
    let k = 0;
    for (let i = 0; i < hand.length; i++) if (hand[i] !== palette && hand[i] !== canvas) hand[k++] = hand[i];
    hand.length = k;
}

function winner(s, from, random, options) {
    const count = s.hands.length;
    let alive = 0;
    for (let q = 0; q < count; q++) if (!s.out[q]) alive++;
    let seat = from;
    for (;;) {
        if (alive === 1) return s.out.indexOf(false);
        seat = (seat + 1) % count;
        if (s.out[seat]) continue;
        if (!s.hands[seat].length || !step(s, seat, random, options)) {
            s.out[seat] = true;
            alive--;
        }
    }
}

/**
 * view：{ seat, hand, palettes（脱落は null）, rule, counts（手札の枚数）, unseen }。
 * candidates（[{ palette, canvas }]）のうち、勝ちの多いものの位置を返す。
 * 回数の first の割合を全部の候補に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, candidates, random, options) {
    const { seat, hand, palettes, rule, counts } = view;
    const tables = palettes.map(p => {
        const t = new Int16Array(SIZE);
        p?.forEach(card => add(t, card));
        return t;
    });
    const first = Math.max(4, Math.ceil(options.rollouts * options.first / candidates.length));
    const keepers = Math.min(options.keepers, candidates.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const wins = candidates.map(() => 0);
    let alive = candidates.map((_, i) => i);
    const ranked = () => [...alive].sort((a, b) => wins[b] - wins[a] || a - b);
    const unseen = [...view.unseen];
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked().slice(0, keepers);
        for (let i = unseen.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            const t = unseen[i]; unseen[i] = unseen[j]; unseen[j] = t;
        }
        let at = 0;
        const dealt = counts.map((n, q) => (q === seat || !palettes[q] ? null : unseen.slice(at, at += n)));
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const i of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                hands: dealt.map((h, q) => (q === seat ? hand.slice() : h ? h.slice() : [])),
                tables: tables.map(t => t.slice()), out: palettes.map(p => !p), rule
            };
            apply(s, seat, candidates[i].palette ?? -1, candidates[i].canvas ?? -1);
            if (winner(s, seat, rng, options) === seat) wins[i]++;
        }
    }
    return ranked()[0];
}
