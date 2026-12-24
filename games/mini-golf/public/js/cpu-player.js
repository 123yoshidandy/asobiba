/**
 * CPU の打ち方を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。ぶれには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 操作は shot（角度と強さ）だけ。強さの段階で、狙いの作り方とぶれが違う
 * - やさしい：カップに向けて打つが、狙いが大きくぶれる。ときどき（15%）でたらめに打つ
 * - ふつう：カップ（壁があれば、見える道すじの先）に向けて、まっすぐ狙う。ぶれは中くらい。壁の跳ね返りは使わない
 * - つよい：角度と強さを何通りも物理で試し（壁の跳ね返り・風車・斜面・水たまりも含む）、入るか、いちばん近づく打ち方を選ぶ。ぶれは小さい
 * - ヒント（suggest）は、強さによらず、つよいと同じ読み（ぶれなし）で選ぶ
 */

import { createRandom } from './random.js';
import {
    BALL_R, MAX_SHOT_SPEED, MU, simulateShot, lineClear, lineDry, routeRemaining, routePoint, routeLength, normalizeAngle, normalizePower,
    pointInPolygon, TWO_PI
} from './physics.js';
import { MIN_POWER } from './game.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'aim', angleSigma: 0.28, powerSigma: 0.35, randomRate: 0.15 },
    normal: { kind: 'aim', angleSigma: 0.05, powerSigma: 0.1, randomRate: 0 },
    strong: { kind: 'search', angleSigma: 0.04, powerSigma: 0.05, randomRate: 0 },
    random: { kind: 'aim', angleSigma: 0, powerSigma: 0, randomRate: 1 } // でたらめ（強さを測る比較用）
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
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// 平均 0・標準偏差 1 ほどのぶれ（一様な乱数3つの和）
const gauss = (random) => (random() + random() + random() - 1.5) * 2;

const angleTo = (ax, ay, bx, by) => atan2(by - ay, bx - ax);
// Math.atan2 は実行環境で値がずれうるが、CPU の狙いは記録されない（角度は丸めて記録する）ので使ってよい
const atan2 = Math.atan2;
const dist = (ax, ay, bx, by) => Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);

// 距離 d を転がして止まる強さ（0〜1）
const powerForDistance = (d) => Math.min(1, Math.sqrt(2 * MU * d) / MAX_SHOT_SPEED);

// ---- ふつう・やさしい：まっすぐ狙う ----

// 見える道すじの先を、まっすぐ狙う打ち方（ぶれなし）
export function aimShot(game, seat) {
    const hole = game.hole;
    const ball = game.state.balls[seat];
    const shot = straightShot(hole, ball);
    if (!hole.wind) return shot;
    // 風で流される分（おおよそ 加速×距離÷摩擦）だけ、風上を狙う
    const d = (shot.power * MAX_SHOT_SPEED) ** 2 / (2 * MU);
    const k = 0.7 * d / MU;
    const x = Math.cos(shot.angle) * d - hole.wind.ax * k;
    const y = Math.sin(shot.angle) * d - hole.wind.ay * k;
    return { angle: atan2(y, x), power: powerForDistance(Math.hypot(x, y)) };
}

function straightShot(hole, ball) {
    const cup = hole.cup;
    const visible = (x, y) => lineClear(hole, ball.x, ball.y, x, y, BALL_R) && lineDry(hole, ball.x, ball.y, x, y);
    if (visible(cup[0], cup[1])) {
        const d = dist(ball.x, ball.y, cup[0], cup[1]);
        // カップを少し行きすぎる強さで打つ（遅く入るように、行きすぎは 5 だけ）
        return { angle: angleTo(ball.x, ball.y, cup[0], cup[1]), power: powerForDistance(d + 5) };
    }
    const total = routeLength(hole);
    const remaining = routeRemaining(hole, ball.x, ball.y);
    for (let r = 2; r <= remaining + 2; r += 2) {
        const [x, y] = routePoint(hole, Math.max(0, total - r));
        if (!visible(x, y)) continue;
        return { angle: angleTo(ball.x, ball.y, x, y), power: powerForDistance(dist(ball.x, ball.y, x, y)) };
    }
    // どの点も見えない（めったにない）：道すじの次の頂点へ
    const [x, y] = routePoint(hole, Math.max(0, total - remaining + 6));
    return { angle: angleTo(ball.x, ball.y, x, y), power: powerForDistance(dist(ball.x, ball.y, x, y)) };
}

// ---- つよい：物理で試して選ぶ ----

const inAnyZone = (zones, x, y) => zones.some(z => x >= z.minX && x <= z.maxX && y >= z.minY && y <= z.maxY && pointInPolygon(x, y, z.poly));

// 打ったあとの出来を点にする（大きいほどよい）
function score(hole, res) {
    if (res.result === 'cup') return 1000 - res.ticks * 0.02;
    if (res.result === 'water' || res.result === 'oob') return -300;
    let s = -routeRemaining(hole, res.x, res.y);
    // 次にカップへまっすぐ打てるなら、よい位置
    if (lineClear(hole, res.x, res.y, hole.cup[0], hole.cup[1], BALL_R) && lineDry(hole, res.x, res.y, hole.cup[0], hole.cup[1])) s += 12;
    if (inAnyZone(hole.sand, res.x, res.y)) s -= 6;
    return s;
}

const POWERS = [0.2, 0.35, 0.5, 0.65, 0.8, 1];
const ANGLE_STEPS = 36;

// 物理を何通りも試して、いちばんよい打ち方（ぶれなし）を選ぶ
export function searchShot(game, seat) {
    const hole = game.hole;
    const ball = game.state.balls[seat];
    const clock = game.state.clock;
    const evaluate = (angle, power) => score(hole, simulateShot(hole, ball, { angle: normalizeAngle(angle), power: normalizePower(power) }, clock, { record: false }));
    const candidates = [];
    const tried = new Set();
    const consider = (angle, power) => {
        power = Math.min(1, Math.max(MIN_POWER, power));
        const key = `${Math.round(angle * 1000)},${Math.round(power * 100)}`;
        if (tried.has(key)) return;
        tried.add(key);
        candidates.push({ angle, power, score: evaluate(angle, power) });
    };
    // 全方位を粗く
    for (let i = 0; i < ANGLE_STEPS; i++) {
        const angle = (i * TWO_PI) / ANGLE_STEPS - Math.PI;
        for (const power of POWERS) consider(angle, power);
    }
    // まっすぐ狙う打ち方（ふつうの狙い）も候補に入れる
    const aim = aimShot(game, seat);
    for (const k of [0.8, 0.9, 1, 1.1, 1.25]) consider(aim.angle, aim.power * k);
    candidates.sort((a, b) => b.score - a.score);
    // 上位を細かく探す
    const top = candidates.slice(0, 5);
    for (const c of top) {
        for (const da of [-0.06, -0.03, -0.015, 0.015, 0.03, 0.06]) {
            for (const k of [0.94, 1, 1.06]) consider(c.angle + da, c.power * k);
        }
    }
    candidates.sort((a, b) => b.score - a.score);
    // ぶれても外れにくいものを選ぶ（上位は、少しずらした打ち方の平均も見る）
    let best = null;
    let bestValue = -Infinity;
    for (const c of candidates.slice(0, 6)) {
        let sum = c.score;
        let n = 1;
        for (const [da, k] of [[-0.012, 1], [0.012, 1], [0, 0.96], [0, 1.04]]) {
            sum += evaluate(c.angle + da, Math.min(1, c.power * k));
            n++;
        }
        const value = sum / n;
        if (value > bestValue) { bestValue = value; best = c; }
    }
    return { angle: best.angle, power: best.power };
}

// seat の打ち方（ぶれを入れて）。ゲームの状態は変えない
export function chooseShot(game, seat, profile, random) {
    if (random && random() < profile.randomRate) {
        return { angle: (random() * 2 - 1) * Math.PI, power: 0.25 + random() * 0.75 };
    }
    const base = profile.kind === 'search' ? searchShot(game, seat) : aimShot(game, seat);
    if (!random) return base;
    return {
        angle: base.angle + gauss(random) * profile.angleSigma,
        power: base.power * (1 + gauss(random) * profile.powerSigma)
    };
}

// 今の手番の席 seat の操作を決める（ゲームの状態は変えない）
export function chooseCpuCommand(game, seat, profile) {
    if (game.isOver() || game.state.current !== seat) return null;
    const shot = chooseShot(game, seat, profile, cpuRandom(game, seat));
    return { type: 'shot', angle: normalizeAngle(shot.angle), power: Math.max(MIN_POWER, normalizePower(shot.power)) };
}

// ヒント：seat が打てるなら、おすすめの打ち方（強さによらない・ぶれなし）
export function suggest(game, seat) {
    if (game.isOver() || game.state.current !== seat) return null;
    const shot = searchShot(game, seat);
    return { type: 'shot', angle: normalizeAngle(shot.angle), power: Math.max(MIN_POWER, normalizePower(shot.power)) };
}

// CPU の席が1打する。打てたら true
export function runCpuStep(game, profile, seat = cpuSeat(game)) {
    if (seat === null) return false;
    const command = chooseCpuCommand(game, seat, profile ?? PROFILES.normal);
    return command ? game.applyCommand(seat, command) : false;
}
