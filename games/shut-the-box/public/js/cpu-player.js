/**
 * CPU の手を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - つよい：期待値で選ぶ
 *   - 起きている札の組（2の9乗＝512通り）ごとに、「その手番が終わるまでに付く点数の期待値」を、小さい組から順に正確に計算する
 *   - 出目の合計ごとに、伏せられる組み合わせのうち、伏せたあとの期待値が一番低いものを選ぶ（なければ、残りの札の合計）
 *   - サイコロを1個にできるときは、1個と2個の期待値を比べて低いほうを振る
 *   - ヒントも、この計算で一番よい手を出す（CPU の強さには関係しない）
 * - ふつう：大きい札から伏せる（一番大きい札を含む組み合わせを選ぶ）。2割は、でたらめな組み合わせ。1個にできるときは、残りの合計が小さければ1個
 * - やさしい：1手ごとに 85% は「でたらめ」（伏せる組み合わせもサイコロの数も無作為）。残りの 15% だけ、ふつうと同じ手を選ぶ
 */

import { TILES, canRollOne, combosFor } from './game.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { randomRate: 0.85 },
    normal: { randomRate: 0.2 },
    strong: { exact: true },
    random: { randomRate: 1 } // でたらめに選ぶ（強さを測る比較用）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 旧い強さの名前（hard など）を今の名前に読み替える（保存・画面で読むときに通す）
const OLD_LEVELS = { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' };
export const normalizeLevel = (id) => (Object.hasOwn(LEVELS, id) ? id : (OLD_LEVELS[id] ?? 'normal'));

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ---- 期待値の表 ----

const FULL = (1 << TILES.length) - 1;
const bitOf = (tile) => 1 << (tile - 1);
const maskOf = (tiles) => tiles.reduce((m, t) => m | bitOf(t), 0);
const tilesOf = (mask) => TILES.filter(t => mask & bitOf(t));
const sumOfMask = (mask) => tilesOf(mask).reduce((s, t) => s + t, 0);

// サイコロの合計ごとの確率
const ONE = Object.fromEntries([1, 2, 3, 4, 5, 6].map(t => [t, 1 / 6]));
const TWO = {};
for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) TWO[a + b] = (TWO[a + b] ?? 0) + 1 / 36;

let table = null;

// ev[mask]：その札が起きている状態で、振る前に、これから付く点数の期待値。
// one[mask]・two[mask]：1個・2個を振ったときの期待値
function getTable() {
    if (table) return table;
    const ev = new Float64Array(FULL + 1);
    const one = new Float64Array(FULL + 1);
    const two = new Float64Array(FULL + 1);
    // 合計 t のとき、伏せたあとの期待値の最小（伏せられなければ、残りの合計）
    const bestAfter = (mask, t) => {
        let best = Infinity;
        for (let s = mask; s > 0; s = (s - 1) & mask) {
            if (sumOfMask(s) === t) best = Math.min(best, ev[mask & ~s]);
        }
        return best === Infinity ? sumOfMask(mask) : best;
    };
    for (let mask = 1; mask <= FULL; mask++) {
        let e2 = 0;
        for (const [t, p] of Object.entries(TWO)) e2 += p * bestAfter(mask, Number(t));
        let e1 = 0;
        for (const [t, p] of Object.entries(ONE)) e1 += p * bestAfter(mask, Number(t));
        one[mask] = e1;
        two[mask] = e2;
        ev[mask] = canRollOne(tilesOf(mask)) ? Math.min(e1, e2) : e2;
    }
    table = { ev, one, two };
    return table;
}

// 起きている札（配列）の期待値（テストや画面の確認用）
export const expectedScore = (open) => getTable().ev[maskOf(open)];

// ---- 手の選び方 ----

// 伏せる組み合わせ：伏せたあとの期待値が一番低いもの
function bestCombo(open, combos) {
    const { ev } = getTable();
    const mask = maskOf(open);
    let best = combos[0];
    let bestValue = Infinity;
    for (const combo of combos) {
        const value = ev[mask & ~maskOf(combo)];
        if (value < bestValue - 1e-12) {
            best = combo;
            bestValue = value;
        }
    }
    return best;
}

// 大きい札を含む組み合わせ（同じなら、札の数が少ないもの）
function greedyCombo(combos) {
    return [...combos].sort((a, b) => Math.max(...b) - Math.max(...a) || a.length - b.length)[0];
}

// ふつう・やさしいが、サイコロを1個にするか
const greedyOne = (open) => open.reduce((s, t) => s + t, 0) <= 6;

// 振る：サイコロの数
function chooseDice(open, rand, profile) {
    if (!canRollOne(open)) return 2;
    if (profile.exact) {
        const { one, two } = getTable();
        const mask = maskOf(open);
        return one[mask] <= two[mask] ? 1 : 2;
    }
    if (rand() < profile.randomRate) return rand() < 0.5 ? 1 : 2;
    return greedyOne(open) ? 1 : 2;
}

// ゲームから、その席の判断に要る情報だけを取り出す
export function stateOf(game) {
    return { phase: game.phase, open: [...game.open], total: game.total() };
}

function decide(state, rand, profile) {
    if (state.phase === 'roll') return { type: 'roll', dice: chooseDice(state.open, rand, profile) };
    const combos = combosFor(state.open, state.total);
    if (combos.length === 0) throw new Error('伏せられる組み合わせがありません');
    if (profile.exact) return { type: 'shut', tiles: bestCombo(state.open, combos) };
    if (rand() < profile.randomRate) return { type: 'shut', tiles: combos[Math.floor(rand() * combos.length)] };
    return { type: 'shut', tiles: greedyCombo(combos) };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(stateOf(game), cpuRandom(game, seat), profile);
}

// ヒント：seat のおすすめの手（期待値で選んだ手。CPU の強さには関係しない）。seat の番でなければ null
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// seat の CPU に1手打たせる。決めた手が断られたら、必ず進む手（2個を振る・最初の組み合わせを伏せる）を打つ
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (game.phase === 'roll') return game.applyCommand(seat, { type: 'roll', dice: 2 });
    return game.applyCommand(seat, { type: 'shut', tiles: game.combos()[0] });
}
