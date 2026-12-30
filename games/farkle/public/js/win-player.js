/**
 * 「つよい」CPU の終盤の判断：全員の点を見て、勝つ見込みが一番高い取り方と、続けるか止めるかを選ぶ（序盤と、ヒントは cpu-player.js の期待値のまま）
 *
 * 勝つ見込みの作り方（表はファイルに持たず、最初に使うときに、サイコロの出目の確率から計算する）
 * 1. reach[n][k]：n 個を振るところから、あと k×50 点以上を1つのターンで取れる確率（その確率が一番高くなる打ち方で）
 * 2. turn[k]：期待値が一番高くなる打ち方で、1つのターンがちょうど k×50 点になる確率（0 はファークル）
 * 3. duel：2人で、次に打つ人（点 a）が相手（点 b）に勝つ確率。turn を使い、250点刻みで、くり返し計算して求める
 * 4. 3人以上は、相手ごとの2人の勝つ確率を掛け合わせて、全員の和で割る
 * 手番の中は、止めたときとファークルしたときの勝つ見込みから、後ろから順に計算する
 * 自分が目標に届くときと、最後の一巡では、後ろの人が追い越せない確率（reach から）を使う
 */

import { takeOptions } from './game.js';

const STEP = 50;
const GRID = 250;
const REACH = 240;    // reach を作る点の上限（×50）
const OVER = 5000;    // 目標（か首位）をこれだけ超える点からは、止める

// だれかの点が目標のこれだけ手前に来てから使う（それより前は、期待値の打ち方と強さが変わらず、計算だけが増える）
const NEAR = 2500;
const SWEEPS = 30;    // duel のくり返しの上限（変化が小さくなれば止める）
const EVEN = 0.6;     // 3人以上で、相手ごとの確率を掛け合わせた値をならす強さ（CPU 同士の対戦で決めた）

const rest = (n, count) => (count === n ? 6 : n - count);

let rolls = null;     // rolls[n]：n 個の出目の組ごとの確率と、取り方（取る個数 → 一番高い点）
let reach = null;

function buildRolls(outcomesOf) {
    rolls = [null];
    for (let n = 1; n <= 6; n++) rolls.push(outcomesOf(n));
    reach = Array.from({ length: 7 }, () => new Float64Array(REACH + 1).fill(1));
    for (let k = 1; k <= REACH; k++) {
        for (let n = 1; n <= 6; n++) {
            let value = 0;
            for (const { prob, options } of rolls[n]) {
                let best = 0;
                for (const [count, points] of options) {
                    const need = k - points / STEP;
                    const v = need <= 0 ? 1 : reach[rest(n, count)][need];
                    if (v > best) best = v;
                }
                value += prob * best;
            }
            reach[n][k] = value;
        }
    }
}

// 1つのターンで need 点以上を取れる確率
function chance(need) {
    const k = Math.ceil(need / STEP);
    return k <= 0 ? 1 : k > REACH ? 0 : reach[6][k];
}

// 期待値が一番高くなる打ち方で、1つのターンの点の分かれ方
function turnDistribution(expectedValue) {
    const mass = Array.from({ length: 7 }, () => new Float64Array(REACH + 1));
    const turn = new Float64Array(REACH + 1);
    mass[6][0] = 1;
    for (let k = 0; k <= REACH; k++) {
        for (let n = 1; n <= 6; n++) {
            const m = mass[n][k];
            if (!m) continue;
            for (const { prob, options } of rolls[n]) {
                if (!options.length) {
                    turn[0] += m * prob;
                    continue;
                }
                let best = -1, p = 0, next = 6;
                for (const [count, points] of options) {
                    const total = k * STEP + points;
                    const value = Math.max(total, expectedValue(rest(n, count), total));
                    if (value > best) { best = value; p = total; next = rest(n, count); }
                }
                const at = Math.min(REACH, p / STEP);
                if (p >= expectedValue(next, p) || at === REACH) turn[at] += m * prob;
                else mass[next][at] += m * prob;
            }
        }
    }
    return turn;
}

let cache = null; // 目標の点ごとの duel（目標は1つだけ覚える）

function duelTable(target, expectedValue) {
    if (cache?.target === target) return cache;
    const turn = turnDistribution(expectedValue);
    const points = [];
    for (let s = 0; s < target - STEP; s += GRID) points.push(s);
    points.push(Math.max(STEP, target - STEP));
    if (points.length < 2) points.unshift(0);
    const size = points.length;
    const table = Array.from({ length: size }, () => new Float64Array(size).fill(0.5));
    cache = { target, points, table };
    const bins = [];
    turn.forEach((prob, k) => { if (prob > 1e-7) bins.push([k * STEP, prob]); });
    for (let sweep = 0; sweep < SWEEPS; sweep++) {
        let change = 0;
        for (let i = size - 1; i >= 0; i--) {
            for (let j = size - 1; j >= 0; j--) {
                const a = points[i];
                const b = points[j];
                let value = 0;
                for (const [x, prob] of bins) {
                    const total = a + x;
                    if (total >= target) value += prob * holds(total, b);
                    else value += prob * (1 - lookup(cache, b, total));
                }
                change = Math.max(change, Math.abs(value - table[i][j]));
                table[i][j] = value;
            }
        }
        if (change < 0.002) break;
    }
    return cache;
}

// 点 total を、点 score の人があと1回のターンで越えられない見込み（同点は半分）
const holds = (total, score) => 1 - (chance(total - score) + chance(total - score + STEP)) / 2;

// duel の値（点の間は、まっすぐ補う）
function lookup({ points, table }, a, b) {
    const last = points.length - 1;
    const i = Math.min(last - 1, Math.floor(a / GRID));
    const j = Math.min(last - 1, Math.floor(b / GRID));
    const u = Math.min(1, (a - points[i]) / (points[i + 1] - points[i]));
    const v = Math.min(1, (b - points[j]) / (points[j + 1] - points[j]));
    return (table[i][j] * (1 - v) + table[i][j + 1] * v) * (1 - u) + (table[i + 1][j] * (1 - v) + table[i + 1][j + 1] * v) * u;
}

// このターンを終えたときに total 点になる場合の、勝つ見込み
function standing(state, duel, total) {
    const { seat, scores, target, final } = state;
    const count = scores.length;
    if (final !== null && final !== seat || total >= target) {
        let value = 1;
        for (let k = 1; k < count; k++) {
            const s = (seat + k) % count;
            // まだ打てる人は追い越せない確率、打ち終えた人は点を比べる
            const waiting = final === null || final === seat || k < (final - seat + count) % count;
            if (waiting) value *= holds(total, scores[s]);
            else value *= total > scores[s] ? 1 : total === scores[s] ? 0.5 : 0;
        }
        return value;
    }
    const after = scores.slice();
    after[seat] = total;
    const order = (s) => (s - seat - 1 + count) % count; // 次に打つ順
    let whole = 0;
    let mine = 0;
    for (let i = 0; i < count; i++) {
        let strength = 1;
        for (let j = 0; j < count; j++) {
            if (i === j) continue;
            strength *= order(i) < order(j) ? lookup(duel, after[i], after[j]) : 1 - lookup(duel, after[j], after[i]);
        }
        const weight = count === 2 ? strength : strength ** EVEN;
        whole += weight;
        if (i === seat) mine = weight;
    }
    return whole > 0 ? mine / whole : 0;
}

// 終盤か（最後の一巡、または、だれかが目標の近くに来た）
export const isEndgame = ({ final, score, turnPoints, scores, target }) =>
    final !== null || Math.max(score + turnPoints, ...scores) >= target - NEAR;

// 今の出目で、どれを取り、止めるかどうかを選ぶ。返り値は { option, bank }
export function chooseWin(state, outcomesOf, expectedValue) {
    if (!rolls) buildRolls(outcomesOf);
    const duel = duelTable(state.target, expectedValue);
    const { score, turnPoints } = state;
    const best = Math.max(...state.scores.filter((_, s) => s !== state.seat));
    const top = Math.max(0, Math.max(state.target, best) - score) + OVER;
    const cap = Math.ceil(Math.max(top, turnPoints) / STEP);
    const stopAt = (k) => standing(state, duel, score + k * STEP);
    const lost = stopAt(0);
    const bank = new Float64Array(cap + 1);
    const go = Array.from({ length: 7 }, () => new Float64Array(cap + 1));
    // そのターンの点が k×50 で、n 個が残るときの値（止めるか続けるかの良い方）
    const value = (n, k) => (k > cap ? stopAt(k) : Math.max(bank[k], go[n][k]));
    const from = turnPoints / STEP;
    for (let k = cap; k > from; k--) {
        bank[k] = stopAt(k);
        for (let n = 1; n <= 6; n++) {
            let sum = 0;
            for (const { prob, options } of rolls[n]) {
                if (!options.length) { sum += prob * lost; continue; }
                let most = 0;
                for (const [count, points] of options) {
                    const v = value(rest(n, count), k + points / STEP);
                    if (v > most) most = v;
                }
                sum += prob * most;
            }
            go[n][k] = sum;
        }
    }
    let choice = null;
    const n = state.dice.length;
    for (const option of takeOptions(state.dice)) {
        const k = from + option.points / STEP;
        const stop = k > cap ? stopAt(k) : bank[k];
        const more = k > cap ? -1 : go[rest(n, option.count)][k];
        const v = Math.max(stop, more);
        // 同じ見込みなら、点の多い取り方にする
        if (!choice || v > choice.value + 1e-12 || (v > choice.value - 1e-12 && option.points > choice.option.points)) {
            choice = { option, bank: stop >= more, value: v };
        }
    }
    return choice;
}
