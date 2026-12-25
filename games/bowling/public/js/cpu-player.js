/**
 * CPU の投げ方を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。ぶれには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 狙い（どこから、どの向きで、どれだけの強さで）を決めて、そこに「ぶれ」を足して投げる。強さの違いは、狙い方とぶれの大きさ
 *   やさしい：まっすぐ狙うが、ぶれが大きい（ガターも出る）。ひねりと強さもばらつく
 *   ふつう　：まっすぐ（ひねりなし）、1 投目は 1番ピンと 3番ピンの間（ポケット）、2 投目は残りのピンの真ん中へ。ぶれは中くらい
 *   つよい　：残っているピンの形ごとに、投げ方を実際に試して（物理のシミュレーション）、いちばん倒れる投げ方を選ぶ（スペアを狙う）。ぶれは小さい
 * - ヒントは強さによらず、つよいと同じ選び方（ぶれなし）。「狙う位置・角度・強さ・ひねり」の目安を返す
 */

import { createRandom } from './random.js';
import {
    PIN_LAYOUT, ALL_STANDING, ALL_NINE, NINE_LAYOUT, RED_PIN, X_RANGE, listOf, solveAngle, simulateThrow, normalizeParams
} from './physics.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { plan: 'straight', sx: 0.14, sa: 0.017, sp: 0.15, sh: 0.4 },
    normal: { plan: 'straight', sx: 0.04, sa: 0.006, sp: 0.07, sh: 0 },
    strong: { plan: 'search', sx: 0.008, sa: 0.0016, sp: 0.02, sh: 0.03 },
    random: { plan: 'random', sx: 0.3, sa: 0.04, sp: 0.4, sh: 0.8 } // でたらめ（強さを測る比較用）
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
export const normalizeLevel = createNormalizeLevel();

// 今、操作できる CPU の席（なければ null）
export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x7F4A7C15) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// 正規分布のぶれ（Box-Muller）
function gauss(random) {
    const u = Math.max(random(), 1e-9);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

const POCKET = 0.076;   // 1番ピンと 3番ピンの間（右利きの人のポケット）
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 立っているピンの x の平均
function centerOf(mask, layout = PIN_LAYOUT) {
    const xs = listOf(mask).flatMap((on, i) => (on ? [layout[i].x] : []));
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

// ---- ふつう・やさしい：まっすぐ狙う ----

export function straightAim(mask, nine = false) {
    const power = 0.62;
    if (mask === (nine ? ALL_NINE : ALL_STANDING)) {
        const x = 0.2;
        return { x, angle: solveAngle({ x, hook: 0, power, target: POCKET }), power, hook: 0 };
    }
    // 残りのピンの真ん中へ。反対側から斜めに入る（端のピンへ届きやすい）
    const target = centerOf(mask, nine ? NINE_LAYOUT : PIN_LAYOUT);
    const x = clamp(-0.6 * target, -0.35, 0.35);
    return { x, angle: solveAngle({ x, hook: 0, power, target }), power, hook: 0 };
}

// ---- つよい：投げ方を試して選ぶ ----

// 試すときの乱数の元（本番の投球とは別。決まった値）
const EVAL_NOISES_A = [0x1A2B3C, 0x4D5E6F];
const EVAL_NOISES_B = [0x7A8B9C, 0xA1B2C3, 0xD4E5F6];

// 投げ方 params を、noises で試した評価（平均の本数＋全部倒す確率の加点）
// 試すたびに角度を少しずらして、ぶれても倒れる（ガターに落ちにくい）投げ方を選ぶ
const AIM_SLACK = 0.0035;
function evaluate(mask, params, noises, extra) {
    let sum = 0;
    let clear = 0;
    noises.forEach((noise, k) => {
        const shifted = { ...params, angle: params.angle + (k - (noises.length - 1) / 2) * AIM_SLACK };
        const r = simulateThrow({ standing: mask, params: shifted, noise, ...extra });
        sum += r.count;
        if (r.down === mask) clear++;
        // ナインピン：赤いピンだけを残すと 12 点になる
        if (extra.kind === 'nine' && (mask & ~r.down) === (1 << RED_PIN)) sum += 4;
    });
    return sum / noises.length + 3 * clear / noises.length;
}

// 狙う場所の候補：残っているピンの x と、その真ん中
function targetsOf(mask, nine) {
    const set = new Set();
    const layout = nine ? NINE_LAYOUT : PIN_LAYOUT;
    if (mask === (nine ? ALL_NINE : ALL_STANDING)) return nine ? [0, 0.05, 0.1, 0.15] : [0.03, 0.06, 0.09, 0.12];
    // 端のピンは、真ん中を狙うとレーンの縁に近いので、少し内側も試す
    listOf(mask).forEach((on, i) => {
        if (!on) return;
        set.add(Math.round(layout[i].x * 1000) / 1000);
        set.add(Math.round(layout[i].x * 900) / 1000);
    });
    set.add(Math.round(centerOf(mask, layout) * 1000) / 1000);
    return [...set];
}

const searched = new Map(); // 立っているピンの形ごとに、選んだ投げ方（試す乱数は決まっているので、結果は変わらない）

// candle はキャンドルピン。wood（残った倒れたピン）があるときは、毎回探す（覚えない）
export function bestAim(mask, { candle = false, nine = false, wood = [] } = {}) {
    const extra = candle ? { kind: 'candle', wood } : nine ? { kind: 'nine' } : {};
    const key = wood.length ? null : (candle ? mask + 1024 : nine ? mask + 2048 : mask);
    if (searched.has(key)) return searched.get(key);
    const full = mask === (nine ? ALL_NINE : ALL_STANDING);
    const xs = full ? [0.15, 0.3, 0.42, -0.1] : [-0.35, -0.17, 0, 0.17, 0.35];
    // 1 段目：ひねりなしで、投げ始めの位置と狙う場所を広く見る
    let candidates = [];
    for (const x of xs) {
        for (const target of targetsOf(mask, nine)) {
            const params = { x, angle: solveAngle({ x, hook: 0, power: 0.8, target }), power: 0.8, hook: 0 };
            candidates.push({ params, target, score: evaluate(mask, params, EVAL_NOISES_A, extra) });
        }
    }
    candidates.sort((a, b) => b.score - a.score);
    candidates = candidates.slice(0, 4);
    // 2 段目：上位の候補に、ひねりと強さを変えて、別の乱数で試す
    let best = null;
    for (const { params: base, target } of candidates) {
        for (const hook of [0, 0.45, -0.45]) {
            for (const power of [0.65, 0.8, 0.95]) {
                const x = base.x;
                const params = { x, angle: solveAngle({ x, hook, power, target }), power, hook };
                const score = evaluate(mask, params, EVAL_NOISES_B, extra);
                if (!best || score > best.score) best = { params, score };
            }
        }
    }
    const result = normalizeParams(best.params);
    if (key !== null) searched.set(key, result);
    return result;
}

// ---- 投げ方を決める ----

const searchOptions = (game) => (game.mode === 'candlepin' ? { candle: true, wood: game.wood } : game.mode === 'ninepin' ? { nine: true } : {});

// 狙い（ぶれなし）：強さ plan に応じて
function aimFor(game, seat, profile, random) {
    const mask = game.standing;
    if (profile.plan === 'random') {
        const x = (random() * 2 - 1) * X_RANGE;
        return { x, angle: (random() * 2 - 1) * 0.04, power: random(), hook: (random() * 2 - 1) * 0.6 };
    }
    return profile.plan === 'search' ? bestAim(mask, searchOptions(game)) : straightAim(mask, game.mode === 'ninepin');
}

// 今の手番の席 seat の操作を決める（ゲームの状態は変えない）
export function chooseCpuCommand(game, seat, profile) {
    if (game.isOver() || game.state.current !== seat) return null;
    const random = cpuRandom(game, seat);
    const aim = aimFor(game, seat, profile, random);
    const params = normalizeParams({
        x: aim.x + gauss(random) * profile.sx,
        angle: aim.angle + gauss(random) * profile.sa,
        power: aim.power + gauss(random) * profile.sp,
        hook: aim.hook + gauss(random) * profile.sh
    });
    return { type: 'throw', ...params };
}

// ヒント：seat が操作できるなら、おすすめの投げ方（強さによらない・ぶれなし）
export function suggest(game, seat) {
    if (game.isOver() || game.state.current !== seat) return null;
    return { type: 'throw', ...bestAim(game.standing, searchOptions(game)) };
}

// CPU の席が 1 投する。投げられたら true
export function runCpuStep(game, profile, seat = cpuSeat(game)) {
    if (seat === null) return false;
    const command = chooseCpuCommand(game, seat, profile ?? PROFILES.normal);
    return command ? game.applyCommand(seat, command) : false;
}
