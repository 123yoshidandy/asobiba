/**
 * CPU の手を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - ふつう・つよい：振り直しを期待値で選ぶ
 *   - 出目の組（順番を問わない5個）は252通り、残し方の組は462通り。残りの振り直しの回数ぶん、
 *     「残し方 → 振った結果の組と確率」の表を使って、各残し方の期待値を正確に計算する
 *   - 振り終えたときの値は、記入できる欄のうち一番よい欄の値。欄の値は
 *     「点数 − その欄を後に取っておいたときの平均の点数」に、上段ボーナスに近づく分（ボーナスを取れる見込みの差 × 35）を足したもの
 * - つよいは揺れなし。ふつうは欄の値に揺れを混ぜ、ボーナスの見込みを軽く見る
 * - 3列では、欄の値に列の倍率を掛け、列と欄の組から一番よいものを選ぶ
 * - 上から順では、記入できる欄が列ごとに1つなので、その欄の点の期待値で残し方を選ぶ（ふつうは、残し方の見積もりに揺れを混ぜる）
 * - もらい目：もらった出目の見込みが、振るよりどれだけ良いかで決める。1局に1度なので、早いうちは大きく良いときだけもらう
 * - やさしい：1手ごとに 85% は「でたらめ」（残す目も書く欄も無作為）。残りの 15% だけ、期待値を計算せず、一番多い目（ストレートが見えたら続いた目）を残し、点数が一番高い欄に書く
 */

import { CATEGORIES, UPPER, faceOf, pointsFor, legalCategories, countsOf, sheetsOf } from './game.js';
import { createRandom, hashSeed } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

// 欄を後に取っておいたときの平均の点数のめやす（よい戦い方での1欄あたりの平均に近い値）
export const BASELINE = {
    ones: 2.1, twos: 5.3, threes: 8.6, fours: 12.2, fives: 15.7, sixes: 19.2,
    threeKind: 21.7, fourKind: 13.1, fullHouse: 22.6, smallStraight: 29.5, largeStraight: 32.7, yahtzee: 16.9, chance: 22.0
};

// つよいの目安：1人で遊んだ平均の点が高くなるように調整した値（1・2・3の目は、後に取っておく価値を高く見る）
export const STRONG_BASELINE = { ...BASELINE, ones: 5.1, twos: 10.1, threes: 13.4, fours: 12.2, fives: 15.7, sixes: 17.4, threeKind: 21.7, fourKind: 13.1, fullHouse: 22.6, smallStraight: 29.5, largeStraight: 32.7, yahtzee: 16.9, chance: 22 };

export const PROFILES = {
    easy: { greedy: true, noise: 6, randomRate: 0.85 },
    normal: { bonusWeight: 0.5, noise: 4 },
    strong: { bonusWeight: 1.2, noise: 0, baseline: STRONG_BASELINE },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 旧い強さの名前（hard など）を今の名前に読み替える（保存・画面で読むときに通す）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ゲームから、その席の判断に要る情報だけを取り出す
export function stateOf(game, seat) {
    const player = game.players[seat];
    return {
        scores: { ...player.scores },
        ...(player.sheets && { sheets: player.sheets.map(s => ({ ...s })) }),
        dice: [...game.dice],
        rollsLeft: game.rollsLeft,
        rolled: game.hasRolled(),
        ...(game.options.inOrder && { inOrder: true }),
        ...(game.canTake() && game.turn === seat && { take: [...game.lastDice], turnsLeft: game.rounds - game.round, turns: game.rounds })
    };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(stateOf(game, seat), cpuRandom(game, seat), profile);
}

// ヒント：seat のおすすめの手（CPU の「ふつう」が選ぶ手）。seat の番でなければ null
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.normal);
}

// seat の CPU に1手打たせる。決めた手が断られたら、記入できる最初の欄に書く（必ず前に進む）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (!game.hasRolled()) return game.applyCommand(seat, { type: 'roll', keep: [false, false, false, false, false] });
    const column = Array.from({ length: game.columns }, (_, i) => i).find(i => game.legal(i).length > 0) ?? 0;
    return game.applyCommand(seat, { type: 'score', category: game.legal(column)[0], column });
}

// ---- 出目の組の表 ----

// size 個のサイコロの、順番を問わない組をすべて作る（counts[1]〜counts[6]）
function multisets(size) {
    const list = [];
    const counts = [0, 0, 0, 0, 0, 0, 0];
    (function fill(face, left) {
        if (face === 6) {
            counts[6] = left;
            list.push([...counts]);
            return;
        }
        for (let n = left; n >= 0; n--) {
            counts[face] = n;
            fill(face + 1, left - n);
        }
    })(1, size);
    return list;
}

const keyOf = (counts) => counts.reduce((key, n, face) => (face === 0 ? 0 : key * 6 + n), 0);
const diceOf = (counts) => counts.flatMap((n, face) => Array(face === 0 ? 0 : n).fill(face));
const FACTORIAL = [1, 1, 2, 6, 24, 120];

let tables = null;

// HANDS：5個の組（252）、KEEPS：残す組（0〜5個、462）とその振った結果（手の番号と確率）、subKeeps：手ごとに選べる残し方
function getTables() {
    if (tables) return tables;
    const hands = multisets(5).map(counts => ({ counts, dice: diceOf(counts) }));
    const handIndex = new Map(hands.map((h, i) => [keyOf(h.counts), i]));
    const keeps = [];
    const keepIndex = new Map();
    for (let size = 0; size <= 5; size++) {
        multisets(size).forEach(counts => {
            keepIndex.set(keyOf(counts), keeps.length);
            keeps.push({ counts, size, outcomes: [] });
        });
    }
    keeps.forEach(keep => {
        const rolled = 5 - keep.size;
        multisets(rolled).forEach(roll => {
            const ways = FACTORIAL[rolled] / roll.slice(1).reduce((p, n) => p * FACTORIAL[n], 1);
            const hand = keep.counts.map((n, face) => n + roll[face]);
            keep.outcomes.push([handIndex.get(keyOf(hand)), ways / 6 ** rolled]);
        });
    });
    const subKeeps = hands.map(hand => {
        const list = [];
        const counts = [0, 0, 0, 0, 0, 0, 0];
        (function fill(face) {
            if (face === 7) {
                list.push(keepIndex.get(keyOf(counts)));
                return;
            }
            for (let n = 0; n <= hand.counts[face]; n++) {
                counts[face] = n;
                fill(face + 1);
            }
        })(1);
        return list;
    });
    tables = { hands, handIndex, keeps, subKeeps, full: hands.map(h => keepIndex.get(keyOf(h.counts))) };
    return tables;
}

// ---- 欄の値 ----

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

// 上段ボーナスを取れる見込み（upper：上段の合計、openUpper：空いている上段の欄）
export function bonusChance(upper, openUpper) {
    if (upper >= 63) return 1;
    if (openUpper.length === 0) return 0;
    const par = openUpper.reduce((s, c) => s + 3 * faceOf(c), 0);
    const surplus = upper + par - 63;
    return sigmoid((surplus + 1) / (2 + 2.2 * Math.sqrt(openUpper.length)));
}

// 手（dice）で記入できる欄ごとの値を返す関数を作る。factor は列の倍率（ヤッツィーボーナスは倍にしない）
function makeValuer(scores, profile, random, factor = 1) {
    const upper = UPPER.reduce((s, c) => s + (scores[c] ?? 0), 0);
    const openUpper = UPPER.filter(c => scores[c] === null);
    const before = bonusChance(upper, openUpper);
    // 揺れは欄ごとに1回だけ決める（同じ手番の中で、判断がぶれないように）
    const jitter = Object.fromEntries(CATEGORIES.map(c => [c, profile.noise ? (random() * 2 - 1) * profile.noise : 0]));
    return (dice, category) => {
        const { points, bonus } = pointsFor(scores, dice, category);
        let value = points - (profile.baseline ?? BASELINE)[category];
        if (profile.bonusWeight && UPPER.includes(category)) {
            const after = bonusChance(upper + points, openUpper.filter(c => c !== category));
            value += profile.bonusWeight * 35 * (after - before);
        }
        return value * factor + bonus + jitter[category];
    };
}

// 手ごとの一番よい欄・列と値。valuers は列ごとの値の関数
function bestCategory(sheets, dice, valuers, inOrder) {
    let best = null;
    let column = 0;
    let bestValue = -Infinity;
    sheets.forEach((scores, i) => legalCategories(scores, dice, inOrder).forEach(category => {
        const value = valuers[i](dice, category);
        if (value > bestValue) {
            bestValue = value;
            best = category;
            column = i;
        }
    }));
    return { category: best, column, value: bestValue };
}

// 記入の操作。3列（state.sheets がある）なら列も付ける
const scoreCommand = (state, { category, column }) => ({ type: 'score', category, ...(state.sheets && { column }) });

// 残しの組を、実際のサイコロの位置の true/false にする
function keepFlags(dice, counts) {
    const left = [...counts];
    return dice.map(d => {
        if (left[d] > 0) {
            left[d]--;
            return true;
        }
        return false;
    });
}

// random を渡さないときの迷い。局面（得点表・ダイス・残りの振り直し）から作るので、同じ局面なら同じ手を選ぶ
function stateRandom(state) {
    const s = JSON.stringify(state);
    return createRandom(hashSeed(s));
}

// 期待値で、振り直すなら残し方を、振らないなら記入する欄を選ぶ
export function planTurn(state, profile = PROFILES.strong, random = stateRandom(state)) {
    const { hands, handIndex, keeps, subKeeps, full } = getTables();
    const sheets = sheetsOf(state);
    const valuers = sheets.map((scores, i) => makeValuer(scores, profile, random, i + 1));
    const scoreNow = hands.map(h => bestCategory(sheets, h.dice, valuers, state.inOrder));
    const here = handIndex.get(keyOf(countsOf(state.dice)));
    if (state.rollsLeft === 0) return scoreCommand(state, scoreNow[here]);
    // values[h]：手 h から、残りの振り直しを最善に使ったときの値
    let values = scoreNow.map(s => s.value);
    let expected = null;
    for (let r = 1; r <= state.rollsLeft; r++) {
        const prev = values;
        expected = keeps.map(keep => keep.outcomes.reduce((s, [h, p]) => s + p * prev[h], 0));
        values = hands.map((_, h) => Math.max(...subKeeps[h].map(k => expected[k])));
    }
    // 上から順は欄の揺れが効かないので、揺れのある強さは残し方の見積もりを揺らす
    const shake = state.inOrder && profile.noise ? () => (random() * 2 - 1) * profile.noise : () => 0;
    let bestKeep = full[here];
    let bestValue = expected[bestKeep] + shake();
    subKeeps[here].forEach(k => {
        if (k === full[here]) return;
        const value = expected[k] + shake();
        if (value > bestValue + 1e-9) {
            bestKeep = k;
            bestValue = value;
        }
    });
    if (bestKeep === full[here]) return scoreCommand(state, scoreNow[here]);
    return { type: 'roll', keep: keepFlags(state.dice, keeps[bestKeep].counts), expected: expected[bestKeep] };
}

// ---- もらい目 ----

// 早いうちにもらうのに要る差（点）。残りの手番が少なくなるほど、小さくする
export const TAKE_MARGIN = 26;

// もらう値打ち：もらった出目から2回振り直せるときの見込み − 振って始めるときの見込み
export function takeGain(state, profile = PROFILES.strong, random = stateRandom(state)) {
    const { hands, handIndex, keeps, subKeeps } = getTables();
    const sheets = sheetsOf(state);
    const valuers = sheets.map((scores, i) => makeValuer(scores, profile, random, i + 1));
    let values = hands.map(h => bestCategory(sheets, h.dice, valuers, state.inOrder).value);
    for (let r = 0; r < 2; r++) {
        const prev = values;
        const expected = keeps.map(keep => keep.outcomes.reduce((s, [h, p]) => s + p * prev[h], 0));
        values = hands.map((_, h) => Math.max(...subKeeps[h].map(k => expected[k])));
    }
    const fresh = keeps[0].outcomes.reduce((s, [h, p]) => s + p * values[h], 0); // keeps[0] は何も残さない
    return values[handIndex.get(keyOf(countsOf(state.take)))] - fresh;
}

function wantsTake(state, random, profile) {
    if (profile.random || profile.randomRate) return random() < 0.1;
    const margin = TAKE_MARGIN * (state.turnsLeft / Math.max(1, state.turns - 1));
    return takeGain(state, profile, random) > margin;
}

// ---- やさしい ----

function greedyKeep(dice) {
    const counts = countsOf(dice);
    // 4つ以上続いた目があれば、ストレートを狙う
    for (const run of [[1, 2, 3, 4, 5], [2, 3, 4, 5, 6], [1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]]) {
        if (run.every(f => counts[f] > 0)) {
            if (run.length === 5) return null; // そろっている
            const want = [...run];
            return dice.map(d => {
                const i = want.indexOf(d);
                if (i < 0) return false;
                want.splice(i, 1);
                return true;
            });
        }
    }
    // 一番多い目（同じなら大きい目）を残す
    let face = 6;
    for (let f = 6; f >= 1; f--) if (counts[f] > counts[face]) face = f;
    if (counts[face] === 5) return null;
    return dice.map(d => d === face);
}

function greedyCategory(sheets, dice, random, noise, inOrder) {
    let best = null;
    let bestValue = -Infinity;
    sheets.forEach((scores, column) => legalCategories(scores, dice, inOrder).forEach(category => {
        const { points, bonus } = pointsFor(scores, dice, category);
        // チャンスと小さい目は、点数が同じでも少しだけ後回しにする
        const value = (points - (category === 'chance' ? 8 : 0)) * (column + 1) + bonus + (random() * 2 - 1) * noise;
        if (value > bestValue) {
            bestValue = value;
            best = { category, column };
        }
    }));
    return best;
}

// ---- 判断 ----

export function decide(state, random, profile = PROFILES.normal) {
    if (!state.rolled) {
        if (state.take && wantsTake(state, random, profile)) return { type: 'take' };
        return { type: 'roll', keep: [false, false, false, false, false] };
    }
    if (profile.random || (profile.randomRate && random() < profile.randomRate)) {
        if (state.rollsLeft > 0 && random() < 0.5) {
            const keep = state.dice.map(() => random() < 0.5);
            if (!keep.every(Boolean)) return { type: 'roll', keep };
        }
        const legal = sheetsOf(state).flatMap((scores, column) => legalCategories(scores, state.dice, state.inOrder).map(category => ({ category, column })));
        return scoreCommand(state, legal[Math.floor(random() * legal.length)]);
    }
    if (profile.greedy) {
        const keep = state.rollsLeft > 0 ? greedyKeep(state.dice) : null;
        // 何も残さないとき（全部振り直す）も振ってよい
        if (keep && !keep.every(Boolean)) return { type: 'roll', keep };
        return scoreCommand(state, greedyCategory(sheetsOf(state), state.dice, random, profile.noise, state.inOrder));
    }
    const plan = planTurn(state, profile, random);
    return plan.type === 'roll' ? { type: 'roll', keep: plan.keep } : plan;
}
