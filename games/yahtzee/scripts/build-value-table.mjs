/**
 * つよい CPU が使う「このあと取れる点の見込み」の表（public/js/value-table.js）を作る
 * 使い方: node scripts/build-value-table.mjs （1分ほど。結果は毎回同じ）
 * 点数の決まり（game.js の pointsFor・legalCategories）を変えたら、作り直す
 *
 * 1. 1列・5個の得点表の状態（埋まった欄の組 8192 × 上段の合計 0〜63 × ヤッツィーに50点を書いたか）ごとに、
 *    最善に打ったときに、このあと取れる点の平均を、終わりの状態から順に計算する（始めの値は約254.6点）
 * 2. 表をそのまま持つと大きいので、A[欄の組] + B[上段の欄の組][上段の合計] + C[空きの数]（ヤッツィーに50点を書いたときだけ）の
 *    形に、重みつきの最小二乗で近づける（重みは、この表どおりに打った対局で、その状態を通った回数）
 * 3. 上から順は、次に書く欄が決まっていて状態が少ないので、同じ計算の値をそのまま持つ
 */

import { writeFileSync } from 'node:fs';
import { CATEGORIES, UPPER_BONUS_AT, UPPER_BONUS, legalCategories, pointsFor, emptyScores } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

const UNIT = 100; // A と上から順の表は、点の100倍の整数で持つ
const B_UNIT = 4; // B は、点の4倍の整数（-128〜127）で持つ
const FULL = (1 << CATEGORIES.length) - 1;
const YAHTZEE = CATEGORIES.indexOf('yahtzee');

// 5個の出目の組（252通り）と、残し方の組（462通り）
function multisets(size, face = 1) {
    if (face === 6) return [Array(size).fill(6)];
    const list = [];
    for (let n = size; n >= 0; n--) multisets(size - n, face + 1).forEach(rest => list.push([...Array(n).fill(face), ...rest]));
    return list;
}
const HANDS = multisets(5);
const KEEPS = [0, 1, 2, 3, 4, 5].flatMap(size => multisets(size));
const handIndex = new Map(HANDS.map((dice, i) => [dice.join(''), i]));
const keepIndex = new Map(KEEPS.map((dice, i) => [dice.join(''), i]));
const factorial = (n) => (n < 2 ? 1 : n * factorial(n - 1));

// 残し方 → 振った結果の出目の組と確率
const OUTCOMES = KEEPS.map(keep => multisets(5 - keep.length).map(roll => {
    let ways = factorial(roll.length);
    for (let face = 1; face <= 6; face++) ways /= factorial(roll.filter(d => d === face).length);
    return [handIndex.get([...keep, ...roll].sort().join('')), ways / 6 ** roll.length];
}));
const outStart = [0];
OUTCOMES.forEach(list => outStart.push(outStart.at(-1) + list.length));
const outHand = Int32Array.from(OUTCOMES.flat(), o => o[0]);
const outProb = Float64Array.from(OUTCOMES.flat(), o => o[1]);
const SUB = HANDS.map(dice => {
    const found = new Set();
    for (let bits = 0; bits < 32; bits++) found.add(keepIndex.get(dice.filter((_, i) => bits >> i & 1).join('')));
    return Int32Array.from(found);
});

// 欄の組と、ヤッツィーに50点を書いたかから、出目の組ごとに書ける欄と点（[欄, 点, ボーナス]）
function choicesFor(mask, yahtzee, inOrder) {
    const scores = emptyScores();
    CATEGORIES.forEach((c, i) => { if (mask >> i & 1) scores[c] = i === YAHTZEE && yahtzee ? 50 : 0; });
    return HANDS.map(dice => legalCategories(scores, dice, inOrder).map(c => {
        const { points, bonus } = pointsFor(scores, dice, c);
        return [CATEGORIES.indexOf(c), points, bonus];
    }));
}

const final = new Float64Array(252);
const second = new Float64Array(252);
const first = new Float64Array(252);
const expected = new Float64Array(KEEPS.length);
function reroll(from, to) {
    for (let k = 0; k < KEEPS.length; k++) {
        let s = 0;
        for (let i = outStart[k]; i < outStart[k + 1]; i++) s += outProb[i] * from[outHand[i]];
        expected[k] = s;
    }
    if (!to) return;
    for (let h = 0; h < 252; h++) {
        const sub = SUB[h];
        let best = -Infinity;
        for (let i = 0; i < sub.length; i++) if (expected[sub[i]] > best) best = expected[sub[i]];
        to[h] = best;
    }
}

// 手番の始めの値。next(欄, 点, 上段の合計) は、書いたあとの値
function turnValue(choices, upper, next) {
    for (let h = 0; h < 252; h++) {
        let best = -Infinity;
        for (const [c, points, bonus] of choices[h]) {
            const value = points + bonus + next(c, points, upper);
            if (value > best) best = value;
        }
        final[h] = best;
    }
    reroll(final, second);
    reroll(second, first);
    reroll(first, null);
    return expected[0]; // KEEPS[0] は何も残さない
}

// 上段の欄の組ごとに、取りうる上段の合計
const reach = Array.from({ length: 64 }, () => new Set());
reach[0].add(0);
for (let m = 1; m < 64; m++) {
    for (let c = 0; c < 6; c++) {
        if (!(m >> c & 1)) continue;
        for (const u of reach[m ^ (1 << c)]) for (let n = 0; n <= 5; n++) reach[m].add(Math.min(63, u + n * (c + 1)));
    }
}

const after = (upper, c, points) => (c < 6 ? Math.min(UPPER_BONUS_AT, upper + points) : upper);
const crossed = (upper, c, points) => (c < 6 && upper < UPPER_BONUS_AT && upper + points >= UPPER_BONUS_AT ? UPPER_BONUS : 0);

// 自由な順の値。V[(欄の組 * 64 + 上段の合計) * 2 + ヤッツィー]
function solve() {
    const V = new Float64Array((FULL + 1) * 64 * 2);
    const bits = (m) => m.toString(2).replaceAll('0', '').length;
    const masks = Array.from({ length: FULL }, (_, m) => m).sort((a, b) => bits(b) - bits(a));
    for (const mask of masks) {
        for (let y = 0; y <= (mask >> YAHTZEE & 1); y++) {
            const choices = choicesFor(mask, y, false);
            for (const u of reach[mask & 63]) {
                V[(mask * 64 + u) * 2 + y] = turnValue(choices, u, (c, points, upper) => crossed(upper, c, points)
                    + V[((mask | 1 << c) * 64 + after(upper, c, points)) * 2 + (y || (c === YAHTZEE && points === 50) ? 1 : 0)]);
            }
        }
    }
    return V;
}

// 上から順の値。T[(書いた欄の数 * 64 + 上段の合計) * 2 + ヤッツィー]
function solveInOrder() {
    const T = new Float64Array((CATEGORIES.length + 1) * 64 * 2);
    for (let pos = CATEGORIES.length - 1; pos >= 0; pos--) {
        for (let y = 0; y <= (pos > YAHTZEE ? 1 : 0); y++) {
            const choices = choicesFor((1 << pos) - 1, y, true);
            for (const u of reach[(1 << Math.min(pos, 6)) - 1]) {
                T[(pos * 64 + u) * 2 + y] = turnValue(choices, u, (c, points, upper) => crossed(upper, c, points)
                    + T[((pos + 1) * 64 + after(upper, c, points)) * 2 + (y || (c === YAHTZEE && points === 50) ? 1 : 0)]);
            }
        }
    }
    return T;
}

// 表どおりに打った対局で、手番の始めの状態を通った回数を数える（重み）
function visits(V, games) {
    const W = new Float64Array(V.length);
    const random = createRandom(1);
    const roll = (kept) => [...kept, ...Array.from({ length: 5 - kept.length }, () => 1 + Math.floor(random() * 6))].sort();
    const cached = new Map();
    for (let g = 0; g < games; g++) {
        let mask = 0;
        let u = 0;
        let y = 0;
        while (mask !== FULL) {
            W[(mask * 64 + u) * 2 + y]++;
            const key = mask * 2 + y;
            if (!cached.has(key)) cached.set(key, choicesFor(mask, y, false));
            const choices = cached.get(key);
            const value = ([c, points, bonus]) => points + bonus + crossed(u, c, points)
                + V[((mask | 1 << c) * 64 + after(u, c, points)) * 2 + (y || (c === YAHTZEE && points === 50) ? 1 : 0)];
            turnValue(choices, u, (c, points, upper) => crossed(upper, c, points)
                + V[((mask | 1 << c) * 64 + after(upper, c, points)) * 2 + (y || (c === YAHTZEE && points === 50) ? 1 : 0)]);
            let dice = roll([]);
            for (const next of [second, final]) {
                reroll(next, null);
                const sub = SUB[handIndex.get(dice.join(''))];
                const keep = sub.reduce((a, b) => (expected[b] > expected[a] ? b : a));
                dice = roll(KEEPS[keep]);
            }
            const [c, points] = choices[handIndex.get(dice.join(''))].reduce((a, b) => (value(b) > value(a) ? b : a));
            u = after(u, c, points);
            if (c === YAHTZEE && points === 50) y = 1;
            mask |= 1 << c;
        }
    }
    return W;
}

function fit(V, W) {
    const pop = (m) => m.toString(2).replaceAll('0', '').length;
    const rows = [];
    for (let m = 0; m < FULL; m++) {
        for (const u of reach[m & 63]) {
            for (let y = 0; y <= (m >> YAHTZEE & 1); y++) {
                const i = (m * 64 + u) * 2 + y;
                rows.push({ m, b: (m & 63) * 64 + u, y, open: CATEGORIES.length - pop(m), v: V[i], w: W[i] + 0.05 });
            }
        }
    }
    const A = new Float64Array(FULL + 1);
    const B = new Float64Array(4096);
    const C = new Float64Array(CATEGORIES.length + 1);
    const update = (table, keyOf, rest) => {
        const total = new Float64Array(table.length);
        const weight = new Float64Array(table.length);
        for (const r of rows) {
            const k = keyOf(r);
            if (k < 0) continue;
            total[k] += r.w * (r.v - rest(r));
            weight[k] += r.w;
        }
        for (let k = 0; k < table.length; k++) if (weight[k]) table[k] = total[k] / weight[k];
    };
    for (let i = 0; i < 40; i++) {
        update(A, r => (r.y ? -1 : r.m), r => B[r.b]);
        update(B, r => (r.y ? -1 : r.b), r => A[r.m]);
    }
    update(C, r => (r.y ? r.open : -1), r => A[r.m] + B[r.b]); // C は、50点を書いた状態との差
    return { A, B, C };
}

const base64 = (array) => Buffer.from(array.buffer).toString('base64');
const lines = (text) => text.match(/.{1,116}/g).map(line => `'${line}'`).join(' +\n    ');

const V = solve();
const T = solveInOrder();
const { A, B, C } = fit(V, visits(V, 20000));
const a = Uint16Array.from(A, x => Math.round(x * UNIT));
const b = Int8Array.from(B, x => Math.max(-128, Math.min(127, Math.round(x * B_UNIT))));
const t = Uint16Array.from(T, x => Math.round(x * UNIT));

writeFileSync(new URL('../public/js/value-table.js', import.meta.url), `/**
 * つよい CPU が使う「このあと取れる点の見込み」の表（1列・5個）
 * scripts/build-value-table.mjs で作る（手で直さない。作り方は、そのファイルの説明を参照）
 * 最善に打ったときの平均は、自由な順で ${V[0].toFixed(2)} 点、上から順で ${T[0].toFixed(2)} 点
 */

import { CATEGORIES, UPPER, UPPER_BONUS_AT } from './game.js';

// 自由な順：A[埋まった欄の組] + B[上段の欄の組 * 64 + 上段の合計] + C[空きの数]（ヤッツィーに50点を書いたときだけ）
const A = ${lines(base64(a))};
const B = ${lines(base64(b))};
const C = [${[...C].map(x => +x.toFixed(2)).join(', ')}];
// 上から順：T[(書いた欄の数 * 64 + 上段の合計) * 2 + ヤッツィーに50点を書いたか]
const T = ${lines(base64(t))};

const decode = (text) => Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer;
let tables = null; // つよいを使うときに、一度だけ戻す
const load = () => (tables ??= { a: new Uint16Array(decode(A)), b: new Int8Array(decode(B)), t: new Uint16Array(decode(T)) });

// 得点表 scores で、このあと取れる点の見込み（上段ボーナスとヤッツィーボーナスを含む）
export function expectedRest(scores, inOrder = false) {
    const { a, b, t } = load();
    let mask = 0;
    let filled = 0;
    for (let i = 0; i < CATEGORIES.length; i++) {
        if (scores[CATEGORIES[i]] === null) continue;
        mask |= 1 << i;
        filled++;
    }
    if (filled === CATEGORIES.length) return 0;
    const upper = Math.min(UPPER_BONUS_AT, UPPER.reduce((s, c) => s + (scores[c] ?? 0), 0));
    const yahtzee = scores.yahtzee === 50 ? 1 : 0;
    if (inOrder) return t[(filled * 64 + upper) * 2 + yahtzee] / ${UNIT};
    return a[mask] / ${UNIT} + b[(mask & 63) * 64 + upper] / ${B_UNIT} + (yahtzee ? C[CATEGORIES.length - filled] : 0);
}
`);
console.log(`optimal ${V[0].toFixed(3)} / in order ${T[0].toFixed(3)}`);
