/**
 * CPU の手を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - つよい：「いくつで止めるか」を、勝つ確率が最大になるように計算で決める
 *   - P(i, j, k)＝自分の持ち点が i、相手の持ち点が j、このターンの点が k で、自分の番に振るか止めるかを選べるときの、最善に打ったときの勝つ確率
 *   - 止めれば、相手の番で 1 − P(j, i + k, 0)。振れば、1が出る・スネークアイ・点が入る、の確率で重みを付けた値。大きいほうを選ぶ
 *   - 手番が交互に回って循環するので、全部の状態を何度か掃き直して（価値反復）、値が動かなくなるまで繰り返す
 *   - 相手が複数のとき（3〜4人）は、一番持ち点の高い相手と1対1で戦うものとして求める（厳密な最適ではないが、勝ちに一番近い相手が競争相手）
 *   - 目標・変種ごとに1回だけ計算して使い回す（ピッグ100点で 0.2 秒ほど）
 * - ふつう：1回振って増える点の期待値と、1が出て失う点の期待値がつり合う点（ピッグは20点）の6割（ピッグは12点）で止める。目標に届くなら止める。つり合う点どおりに止めても最善にほぼ並ぶので、少し早めにしている
 * - やさしい：1手ごとに 85% は「でたらめ」（振るか止めるかが無作為）。残り 15% だけ、ふつうと同じ
 */

import { VARIANTS, normalizeVariant, outcomesOf } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { randomRate: 0.85, holdRate: 0.4 },
    normal: { holdScale: 0.6 }, // 止める点の目安（ピッグは20点）の6割。目安どおりに止める手は、最善にほぼ並んでしまうので、少し早めに止める
    strong: { optimal: true },
    random: { randomRate: 1, holdRate: 0.4 } // でたらめに選ぶ（強さを測る比較用）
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
    const others = game.players.filter(p => p.id !== seat).map(p => p.score);
    return {
        phase: game.phase,
        variant: game.options.variant,
        target: game.options.target,
        turnPoints: game.turnPoints,
        score: game.players[seat].score,
        best: Math.max(...others) // ほかの人の最高点
    };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(stateOf(game, seat), cpuRandom(game, seat), profile);
}

// ヒント：seat のおすすめの手（CPU の「つよい」が選ぶ手。CPU の強さの設定には関係しない）。seat の番でなければ null
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// seat の CPU に1手打たせる。決めた手が断られたら、必ず前に進む手を打つ
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, { type: 'roll' });
}

// ---- 勝つ確率の表（つよい） ----

const SWEEP_LIMIT = 300;
const EPSILON = 1e-6;
const solutions = new Map();

// 変種と目標ごとの、勝つ確率の表を作る（同じ引数なら使い回す）
export function solve(variant, target) {
    const id = normalizeVariant(variant);
    const key = `${id}:${target}`;
    const cached = solutions.get(key);
    if (cached) return cached;
    const T = target;
    const out = outcomesOf(id);
    const P = new Float64Array(T * T * T).fill(0.5);
    const sol = { variant: id, T, out, P, sweeps: 0 };
    // いちばん回数の多い所なので、表を直接引く（足す順は chances と同じ）
    const probs = Float64Array.from(out.scores, s => s.prob);
    const points = Int32Array.from(out.scores, s => s.points);
    const count = probs.length;
    const { bust, snake } = out;
    for (let sweep = 0; sweep < SWEEP_LIMIT; sweep++) {
        let change = 0;
        for (let i = 0; i < T; i++) {
            for (let j = 0; j < T; j++) {
                const lose = 1 - P[(j * T + i) * T];         // 1が出る：ターンの点を失い、相手の番
                const reset = 1 - P[j * T * T];              // スネークアイ：持ち点も 0 に戻り、相手の番
                const base = bust * lose + snake * reset;
                const row = (i * T + j) * T;
                const rest = T - i;                          // ターンの点がこれ以上なら、止めて勝ち
                for (let k = rest - 1; k >= 0; k--) {
                    let roll = base;
                    for (let n = 0; n < count; n++) {
                        const c = k + points[n];
                        roll += c < rest ? probs[n] * P[row + c] : probs[n];
                    }
                    const hold = k > 0 ? 1 - P[(j * T + i + k) * T] : 0;
                    const value = roll > hold ? roll : hold;
                    const d = value > P[row + k] ? value - P[row + k] : P[row + k] - value;
                    if (d > change) change = d;
                    P[row + k] = value;
                }
            }
        }
        sol.sweeps = sweep + 1;
        if (change < EPSILON) break;
    }
    solutions.set(key, sol);
    return sol;
}

// 表の値を引く。自分の持ち点 i・相手 j・ターンの点 k での、「振る」と「止める」の勝つ確率
export function chances(sol, i, j, k) {
    const { T, out, P } = sol;
    const get = (a, b, c) => (a + c >= T ? 1 : P[(Math.min(a, T - 1) * T + Math.min(b, T - 1)) * T + c]);
    let roll = out.bust * (1 - get(j, i, 0)) + out.snake * (1 - get(j, 0, 0));
    for (const s of out.scores) roll += s.prob * get(i, j, k + s.points);
    // 止めて目標に届くなら、その場で勝ち（確率 1）
    const hold = k <= 0 ? -1 : i + k >= T ? 1 : 1 - get(j, i + k, 0);
    return { roll, hold };
}

// 最初の手番の勝つ確率（先手の有利の確かめ用）
export const firstPlayerWinRate = (variant, target) => solve(variant, target).P[0];

// ---- 判断 ----

// ふつうが止める点：1回振って増える点の期待値と、1が出て失う点の期待値がつり合うところ（ピッグは20点）
export function holdLine(variant) {
    const out = outcomesOf(variant);
    const gain = out.scores.reduce((sum, s) => sum + s.prob * s.points, 0);
    return Math.round(gain / (out.bust + out.snake));
}

function decideOptimal(state) {
    const sol = solve(state.variant, state.target);
    const i = Math.min(state.score, state.target - 1);
    const j = Math.min(state.best, state.target - 1);
    const { roll, hold } = chances(sol, i, j, state.turnPoints);
    return hold >= roll ? { type: 'hold' } : { type: 'roll' };
}

function decideNormal(state, profile) {
    if (state.turnPoints <= 0) return { type: 'roll' };
    if (state.score + state.turnPoints >= state.target) return { type: 'hold' };
    return state.turnPoints >= Math.round(holdLine(state.variant) * (profile.holdScale ?? 1)) ? { type: 'hold' } : { type: 'roll' };
}

// やさしい（とでたらめ）：振るか止めるかが無作為。ただし、必ず合法な手
function decideRandom(state, random, profile) {
    if (state.turnPoints <= 0) return { type: 'roll' };
    // 2個振りは1回で増える点が多いので、同じ割合で止めると、ちょうどよい止めどきに近づいてしまう。止める割合を半分にする
    const rate = VARIANTS[state.variant]?.dice === 2 ? profile.holdRate / 2 : profile.holdRate;
    return random() < rate ? { type: 'hold' } : { type: 'roll' };
}

export function decide(state, random, profile = PROFILES.normal) {
    if (profile.randomRate && random() < profile.randomRate) return decideRandom(state, random, profile);
    return profile.optimal ? decideOptimal(state) : decideNormal(state, profile);
}

