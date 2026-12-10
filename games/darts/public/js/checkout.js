/**
 * 01 のチェックアウト（上がり）の表（DOM に依存しない）
 * 残りの点数を、少ない投数でちょうど 0 にする狙い方の列。ダブルアウトなら、最後はダブル（かインナーブル）
 * 狙いの優先：トリプルの大きい数字、次にシングル、ダブル。最後のダブルは、外れても次の形が残りやすい D20・D16・D8 から
 */

import { aimPoint, aimLabel } from './board.js';

// 狙える場所（優先の順）：{ kind, number, points, double }
const DARTS = [];
for (let n = 20; n >= 1; n--) DARTS.push({ kind: 'T', number: n, points: n * 3, double: false });
for (let n = 20; n >= 1; n--) DARTS.push({ kind: 'S', number: n, points: n, double: false });
DARTS.push({ kind: 'OB', number: 25, points: 25, double: false });
for (let n = 20; n >= 1; n--) DARTS.push({ kind: 'D', number: n, points: n * 2, double: true });
DARTS.push({ kind: 'BULL', number: 25, points: 50, double: true });

// 最後の 1 投として選ぶ順（ダブルアウト）。外れたときに次の上がりが残りやすいものから
const FINISH_ORDER = [20, 16, 8, 12, 10, 18, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];
const DOUBLE_FINISHERS = [
    ...FINISH_ORDER.map(n => DARTS.find(d => d.kind === 'D' && d.number === n)),
    DARTS.find(d => d.kind === 'BULL')
];
// ダブルアウトなしの最後の 1 投：得点の大きい順
const ANY_FINISHERS = [...DARTS].sort((a, b) => b.points - a.points);

// 最後に狙う形の良さ（小さいほど良い）：ダブルアウトなら D20・D16・D8 の順、そのほかは得点の大きい順
const qualityOf = (d) => {
    const i = DOUBLE_FINISHERS.findIndex(f => f.kind === d.kind && f.number === d.number);
    return i >= 0 ? i : 50;
};

const withPoint = (d) => ({ ...d, label: aimLabel(d.kind, d.number), aim: aimPoint(d.kind, d.number) });

const cache = new Map();

// 残り rem を、darts 投以内で上がる狙いの列。上がれなければ null
export function finishRoute(rem, darts = 3, doubleOut = false) {
    if (!Number.isInteger(rem) || rem < 1) return null;
    const key = `${rem}|${darts}|${doubleOut}`;
    if (cache.has(key)) return cache.get(key);
    let route = null;
    for (let k = 1; k <= darts && !route; k++) route = search(rem, k, doubleOut);
    const result = route ? route.map(withPoint) : null;
    cache.set(key, result);
    return result;
}

// ちょうど k 投で上がる列（最初の k-1 投は何でもよく、最後は上がりの形）
function search(rem, k, doubleOut) {
    const finishers = doubleOut ? DOUBLE_FINISHERS : ANY_FINISHERS;
    if (k === 1) {
        const last = finishers.find(d => d.points === rem);
        return last ? [last] : null;
    }
    for (const d of DARTS) {
        const left = rem - d.points;
        if (left < 1) continue;
        const rest = search(left, k - 1, doubleOut);
        if (rest) return [d, ...rest];
    }
    return null;
}

// 次の 1 投で狙うところ（終盤の読み）
//   上がれる列があれば、その最初の狙い。なければ、次の番に上がりやすい残りを作る狙い（残りの上がる投数が少ないもの、同じなら得点が大きいもの）
// 返り値：{ kind, number, points, label, aim: {x, y}, finish: 上がれるか }
export function nextAim(rem, dartsLeft = 3, doubleOut = false) {
    const route = finishRoute(rem, dartsLeft, doubleOut);
    if (route) return { ...route[0], finish: route.length === 1 };
    let best = null;
    for (const d of DARTS) {
        const left = rem - d.points;
        // 0 にならない・ダブルアウトで 1 が残る・上がれない形は選ばない
        if (left < (doubleOut ? 2 : 1)) continue;
        const r = finishRoute(left, 3, doubleOut);
        const needs = r ? r.length : 9;
        // 同じ投数なら、最後に狙うダブルが定番（D20・D16・D8…）の残りを選び、それも同じなら得点が大きい狙い
        const quality = r ? qualityOf(r.at(-1)) : 99;
        if (!best || needs < best.needs || (needs === best.needs && (quality < best.quality || (quality === best.quality && d.points > best.d.points)))) best = { d, needs, quality };
    }
    return { ...withPoint((best ?? { d: DARTS[0] }).d), finish: false };
}
