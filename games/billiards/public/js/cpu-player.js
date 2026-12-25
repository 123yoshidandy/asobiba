/**
 * CPU の手を決める（DOM に依存しない）
 * - 隠れた情報はない（全部見える）。ゲームの乱数は使わない。ぶれには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 狙いの作り方：最小の番号のボール（ここへ最初に当てないとファウル）を、ポケットへ入れる線を引く
 *   「ゴーストボール」＝的球がポケットへ向かうために、手球の中心が当たる位置。手球からそこまでの道と、的球からポケットまでの道が空いているものだけを残す
 * - やさしい：打てる線を無視して、ほぼ最小のボールの方へ打つ（向きが大きくぶれ、強さもでたらめ）。2割だけふつうと同じ打ち方をする
 *   ふつう：入れられる線のうち、いちばんやさしいものを、中くらいのぶれで打つ（強さは距離から決める。回転なし）。なければ、最小のボールへそっと当てる
 *   つよい：入れる線（と、最小のボールで9番を押し込む組み合わせ）を、強さ・打点を変えて物理で何通りも試し、
 *          落とせて、次のボールが打ちやすい所に手球が止まる打ち方を選ぶ。入れられないときは、相手に打ちにくい所へ止まる打ち方を選ぶ。ぶれは小さい
 * - 手球を置けるとき（ブレイク・ファウルのあと）は、置いてから最も入れやすくなる所を選ぶ（やさしいは、でたらめ）
 * - ヒントは強さによらず、つよいと同じ読み（ぶれなし）で選ぶ。狙うボールとポケット、強さの目安も返す
 */

import {
    POCKETS, R, TABLE_W, TABLE_H, HEAD_SPOT, MIN_SPEED, MAX_SPEED, FRICTION_C1, FRICTION_C2,
    simulate, unit, canPlaceCue
} from './physics.js';
import { lowestBall, defaultCueSpot, judgeEight, eightTargets, groupOf, judgeSnooker, snookerTargets, snookerValue, kitchenSpot } from './game.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { mode: 'sloppy', noise: 4, powerNoise: 0.4, normalRate: 0.05 },
    normal: { mode: 'direct', noise: 0.2, powerNoise: 0.06 },
    strong: { mode: 'search', noise: 0.03, powerNoise: 0.02 },
    random: { mode: 'sloppy', noise: 25, powerNoise: 0.6, normalRate: 0 }  // 強さを測る比較用：ほぼでたらめに打つ
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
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

// 正規分布のぶれ（標準偏差 1）
function gaussian(random) {
    const u = Math.max(1e-9, random());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

// ---- 強さ（力）の見積もり ----

// 初速 v0 で、止まるまでに転がる距離
function rollDistance(v0) {
    const k = FRICTION_C1 / FRICTION_C2;
    const T = Math.log((v0 + k) / k) / FRICTION_C2;
    return (v0 - FRICTION_C1 * T) / FRICTION_C2;
}

// 距離 d を転がって止まる初速（二分法）
function speedForDistance(d) {
    let lo = 0;
    let hi = 2000;
    for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (rollDistance(mid) < d) lo = mid; else hi = mid;
    }
    return hi;
}

// 初速 v0 で距離 d を進んだあとの速さ
function speedAfter(v0, d) {
    let v = v0;
    for (let x = 0; x < d && v > 0; x += 2) v -= (FRICTION_C1 + FRICTION_C2 * v) / v * 2;
    return Math.max(0, v);
}

// 速さ vc で当たるために必要な初速（二分法）
function speedForContact(vc, d) {
    let lo = vc;
    let hi = MAX_SPEED * 1.5;
    for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (speedAfter(mid, d) < vc) lo = mid; else hi = mid;
    }
    return hi;
}

const powerOfSpeed = (v) => Math.max(1, Math.min(100, Math.round(1 + (v - MIN_SPEED) / (MAX_SPEED - MIN_SPEED) * 99)));

// 的球を距離 dTarget だけ転がすのに必要な、手球の強さ（dCue：手球が当たる位置までの距離、cos：当たる向きと的球の向きの内積）
export function powerFor(dCue, dTarget, cos) {
    const vObj = speedForDistance(dTarget + 20);
    const vc = vObj / (0.975 * Math.max(cos, 0.2));
    return powerOfSpeed(speedForContact(vc, dCue));
}

// ---- 線を引く（幾何） ----

const dist = (ax, ay, bx, by) => Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);

// 点 (px, py) から、線分 a→b までの距離
function segmentDistance(px, py, ax, ay, bx, by) {
    const vx = bx - ax;
    const vy = by - ay;
    const l2 = vx * vx + vy * vy;
    let t = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return dist(px, py, ax + vx * t, ay + vy * t);
}

// 線分 a→b が、ほかのボール（skip 以外）の中心から min より離れているか
function clear(balls, skip, ax, ay, bx, by, min = 2 * R - 0.1) {
    for (const b of balls) {
        if (b.out || skip.includes(b.id)) continue;
        if (segmentDistance(b.x, b.y, ax, ay, bx, by) < min) return false;
    }
    return true;
}

// 点から向き (ux, uy) へ進んで、ボールの中心が動ける範囲の外へ出る所
function exitPoint(px, py, ux, uy) {
    let s = Infinity;
    if (ux > 1e-9) s = Math.min(s, (TABLE_W - R - px) / ux);
    else if (ux < -1e-9) s = Math.min(s, (R - px) / ux);
    if (uy > 1e-9) s = Math.min(s, (TABLE_H - R - py) / uy);
    else if (uy < -1e-9) s = Math.min(s, (R - py) / uy);
    s = Math.max(0, s);
    return { x: px + ux * s, y: py + uy * s, s };
}

const inCenterArea = (x, y) => x >= R && x <= TABLE_W - R && y >= R && y <= TABLE_H - R;

/**
 * 手球 cue から、的球 target をポケット pocket へ入れる線（入れられないなら null）
 * 返り値: { pocket, dx, dy（手球が進む向き）, dCue, dTarget, cos, difficulty, ghost }
 */
export function pocketLine(balls, cue, target, pocket) {
    const P = POCKETS[pocket];
    const dTarget = dist(target.x, target.y, P.x, P.y);
    if (dTarget < 1e-6) return null;
    const ux = (P.x - target.x) / dTarget;
    const uy = (P.y - target.y) / dTarget;
    const gx = target.x - ux * 2 * R;
    const gy = target.y - uy * 2 * R;
    if (!inCenterArea(gx, gy)) return null;
    const dCue = dist(cue.x, cue.y, gx, gy);
    if (dCue < 1e-6) return null;
    const dx = (gx - cue.x) / dCue;
    const dy = (gy - cue.y) / dCue;
    const cos = dx * ux + dy * uy;
    if (cos < 0.2) return null;
    // 的球がポケットの口まで届くか（クッションの縁で出る所が、ポケットの近くか）
    const exit = exitPoint(target.x, target.y, ux, uy);
    if (dist(exit.x, exit.y, P.x, P.y) > P.r * 0.8) return null;
    if (!clear(balls, [0, target.id], cue.x, cue.y, gx, gy)) return null;
    if (!clear(balls, [0, target.id], target.x, target.y, exit.x, exit.y)) return null;
    return { pocket, dx, dy, dCue, dTarget, cos, difficulty: dTarget * dCue / Math.max(cos, 0.15), ghost: { x: gx, y: gy } };
}

// 手球 cue から、的球 target を入れられる線をやさしい順に並べる
export function pocketLines(balls, cue, target) {
    const lines = [];
    for (let p = 0; p < POCKETS.length; p++) {
        const line = pocketLine(balls, cue, target, p);
        if (line) lines.push(line);
    }
    return lines.sort((a, b) => a.difficulty - b.difficulty);
}

// 手球 cue から、最小のボール low で 9番を押し込む線（組み合わせ）
function comboLines(balls, cue, low, nine) {
    const lines = [];
    for (let p = 0; p < POCKETS.length; p++) {
        const P = POCKETS[p];
        const d9 = dist(nine.x, nine.y, P.x, P.y);
        const ux = (P.x - nine.x) / d9;
        const uy = (P.y - nine.y) / d9;
        const g2x = nine.x - ux * 2 * R;
        const g2y = nine.y - uy * 2 * R;
        if (!inCenterArea(g2x, g2y)) continue;
        const exit = exitPoint(nine.x, nine.y, ux, uy);
        if (dist(exit.x, exit.y, P.x, P.y) > P.r * 0.8) continue;
        const dL = dist(low.x, low.y, g2x, g2y);
        if (dL < 1e-6) continue;
        const vx = (g2x - low.x) / dL;
        const vy = (g2y - low.y) / dL;
        if (vx * ux + vy * uy < 0.5) continue;
        const g1x = low.x - vx * 2 * R;
        const g1y = low.y - vy * 2 * R;
        if (!inCenterArea(g1x, g1y)) continue;
        const dCue = dist(cue.x, cue.y, g1x, g1y);
        if (dCue < 1e-6) continue;
        const dx = (g1x - cue.x) / dCue;
        const dy = (g1y - cue.y) / dCue;
        const cos = dx * vx + dy * vy;
        if (cos < 0.5) continue;
        if (!clear(balls, [0, low.id], cue.x, cue.y, g1x, g1y)) continue;
        if (!clear(balls, [0, low.id, nine.id], low.x, low.y, g2x, g2y)) continue;
        if (!clear(balls, [0, nine.id], nine.x, nine.y, exit.x, exit.y)) continue;
        lines.push({ pocket: p, dx, dy, dCue, dTarget: d9 + dL, cos: cos * (vx * ux + vy * uy), difficulty: d9 * dL * dCue / Math.max(cos, 0.3) / Math.max(vx * ux + vy * uy, 0.5), combo: true });
    }
    return lines.sort((a, b) => a.difficulty - b.difficulty);
}

// 手球がここにあるときの、次のボール target の打ちやすさ（0〜1）
export function positionEase(balls, cue, target) {
    if (target === null || !balls[0]) return 0;
    let best = Infinity;
    for (let p = 0; p < POCKETS.length; p++) {
        const line = pocketLine(balls, cue, balls[target], p);
        if (line && line.difficulty < best) best = line.difficulty;
    }
    return best === Infinity ? 0 : 1 / (1 + best / 6000);
}

// 打つ人が当ててよいボール（group は打つ人の組。ナインボールは最小の番号だけ）
function targetsOf(game, balls, group) {
    if (game.variant === 'eight') return eightTargets(balls, group);
    if (game.variant === 'snooker') return snookerTargets(balls, game.state.onColour);
    const low = lowestBall(balls);
    return low === null ? [] : [low];
}

// 当ててよいボールのうち、いちばん打ちやすいもの
const bestEase = (balls, cue, ids) => ids.reduce((max, id) => Math.max(max, positionEase(balls, cue, id)), 0);

const nearest = (balls, cue, ids) => [...ids].sort((a, b) => dist(cue.x, cue.y, balls[a].x, balls[a].y) - dist(cue.x, cue.y, balls[b].x, balls[b].y));

// ---- 手球を置く場所 ----

// 手球を置いて打てるとき、最も入れやすくなる場所（なければ既定の場所）
function chooseCueSpot(game, kitchen) {
    const balls = game.state.balls;
    if (game.variant === 'snooker') return snookerCueSpot(game);
    if (kitchen) return { x: HEAD_SPOT.x, y: HEAD_SPOT.y };
    let best = null;
    for (const low of targetsOf(game, balls, game.state.groups?.[game.state.current])) for (let p = 0; p < POCKETS.length; p++) {
        const t = balls[low];
        const P = POCKETS[p];
        const d = dist(t.x, t.y, P.x, P.y);
        const ux = (P.x - t.x) / d;
        const uy = (P.y - t.y) / d;
        for (const back of [25, 45, 70]) {
            const spot = { x: t.x - ux * (2 * R + back), y: t.y - uy * (2 * R + back) };
            if (!canPlaceCue(balls, spot.x, spot.y)) continue;
            const ease = positionEase(withCue(balls, spot), spot, low);
            if (!best || ease > best.ease) best = { spot, ease };
        }
    }
    return best && best.ease > 0 ? best.spot : defaultCueSpot(balls);
}

// スヌーカー：手前の線より下の、決まった何か所かから、いちばん入れやすい所
function snookerCueSpot(game) {
    const balls = game.state.balls;
    const targets = targetsOf(game, balls, null);
    let best = null;
    for (const x of [30, 50, 74, 96]) {
        for (const y of [196, 215]) {
            if (!canPlaceCue(balls, x, y, { kitchen: true })) continue;
            const spot = { x, y };
            const ease = bestEase(withCue(balls, spot), spot, targets);
            if (ease > 0 && (!best || ease > best.ease)) best = { spot, ease };
        }
    }
    return best?.spot ?? kitchenSpot(balls);
}

// 入れられる線がないときに当てにいくボール：まっすぐ届くもの（なければ、いちばん近いもの）。当て所も少しずらして探す
function openAim(balls, cue, targets) {
    for (const id of nearest(balls, cue, targets)) {
        const t = balls[id];
        const base = unit(t.x - cue.x, t.y - cue.y);
        if (!base) continue;
        for (const off of [0, -0.7, 0.7]) {
            const x = t.x - base.dy * off * 2 * R;
            const y = t.y + base.dx * off * 2 * R;
            if (clear(balls, [0, id], cue.x, cue.y, x, y)) return { x, y, id };
        }
    }
    const id = nearest(balls, cue, targets)[0];
    return { x: balls[id].x, y: balls[id].y, id };
}

// 手球を spot に置いたボールの並び
function withCue(balls, spot) {
    const copy = balls.map(b => ({ ...b }));
    copy[0] = { id: 0, x: spot.x, y: spot.y, out: false };
    return copy;
}

// ---- 打ち方を決める ----

// 向き (dx, dy) を deg 度（小数）回す
function rotate(dx, dy, deg) {
    const a = deg * Math.PI / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return { dx: dx * c - dy * s, dy: dx * s + dy * c };
}

function makeCommand(dx, dy, power, spin, cue, { noiseDeg = 0, powerNoise = 0, random = null } = {}) {
    let d = { dx, dy };
    let p = power;
    if (random && noiseDeg) d = rotate(dx, dy, gaussian(random) * noiseDeg);
    if (random && powerNoise) p = power * (1 + gaussian(random) * powerNoise);
    const u = unit(d.dx, d.dy);
    const command = { type: 'shoot', dx: u.dx, dy: u.dy, power: Math.max(1, Math.min(100, Math.round(p))), spin };
    if (cue) command.cue = { x: Math.round(cue.x * 100) / 100, y: Math.round(cue.y * 100) / 100 };
    return command;
}

// 最初の1打（ブレイク）：ラックの先頭（1番）へ、強く
function breakCommand(game, profile, random, cue) {
    // ラックの先頭（いちばん手前のボール）。ナインボールは1番
    const b1 = game.variant === 'eight' ? game.state.balls.slice(1).reduce((a, b) => (b.y > a.y ? b : a)) : game.state.balls[1];
    const power = profile.mode === 'search' ? 100 : profile.mode === 'direct' ? 88 : 55 + Math.floor(random() * 25);
    return makeCommand(b1.x - cue.x, b1.y - cue.y, power, 0, cue, { noiseDeg: profile.noise, powerNoise: 0, random });
}

// 最小のボールへ、そっと当てる（入れられないときの安全な打ち方）
function safeCommand(balls, cue, low, power, spin, cuePlace, shaker) {
    const t = balls[low];
    return makeCommand(t.x - cue.x, t.y - cue.y, power, spin, cuePlace, shaker);
}

/**
 * 手を決める。strong のときは候補を物理で試す。meta に、狙ったボールとポケット（ヒントで使う）を入れる
 * random が null なら、ぶれなし
 */
function decide(game, seat, profile, random) {
    const s = game.state;
    const place = game.placement;
    const balls0 = s.balls;
    const group = s.groups?.[seat] ?? null;
    const targets = targetsOf(game, balls0, group);
    const shaker = { noiseDeg: profile.noise, powerNoise: profile.powerNoise, random };
    // 手球の位置
    let cue = null;
    let cuePlace = null;
    const snooker = game.variant === 'snooker';
    if (place === 'kitchen') {
        cue = snooker ? snookerCueSpot(game) : { x: HEAD_SPOT.x, y: HEAD_SPOT.y };
        cuePlace = cue;
    } else if (place === 'free' || balls0[0].out) {
        if (profile.mode === 'sloppy' && random && place === 'free') {
            // 適当な所（ヘッドスポットの近く）に置く
            cue = defaultCueSpot(balls0);
        } else {
            cue = chooseCueSpot(game, false);
        }
        cuePlace = place === 'free' || balls0[0].out ? cue : null;
    } else {
        cue = { x: balls0[0].x, y: balls0[0].y };
    }
    const balls = withCue(balls0, cue);
    if (place === 'kitchen' && !snooker) return { command: breakCommand(game, profile, random ?? (() => 0.5), cue), meta: { ball: game.variant === 'eight' ? null : 1, pocket: null } };
    if (!targets.length) return { command: safeCommand(balls, cue, 1, 30, 0, cuePlace, shaker), meta: { ball: null, pocket: null } };

    // 当ててよいボールの、入れられる線をやさしい順に（線がなければ、いちばん近いボール）
    const lines = targets.flatMap(id => pocketLines(balls, cue, balls[id]).map(line => ({ ...line, ball: id }))).sort((a, b) => a.difficulty - b.difficulty);
    const open = snooker && !lines.length ? openAim(balls, cue, targets) : null;
    const low = lines[0]?.ball ?? open?.id ?? nearest(balls, cue, targets)[0];
    // スヌーカーでは、間に別の球があれば、当て所をずらして打つ
    const aimed = open ? Object.assign(balls.map(b => ({ ...b })), { [low]: { ...balls[low], x: open.x, y: open.y } }) : balls;

    if (profile.mode === 'sloppy') {
        // 2割はふつうと同じ。あとは、最小のボールの方へ、大きくぶれて打つ
        if (random() < profile.normalRate && lines.length) return directFrom(lines[0], cuePlace, PROFILES.normal, random, lines[0].ball);
        const power = 25 + Math.floor(random() * 56);
        return { command: safeCommand(aimed, cue, low, power, 0, cuePlace, shaker), meta: { ball: low, pocket: null } };
    }
    if (profile.mode === 'direct') {
        if (lines.length) return directFrom(lines[0], cuePlace, profile, random, lines[0].ball);
        return { command: safeCommand(aimed, cue, low, snooker ? 45 : 30, 0, cuePlace, shaker), meta: { ball: low, pocket: null } };
    }
    return search(game, seat, balls, cue, cuePlace, low, lines, shaker, targets, group);
}

function directFrom(line, cuePlace, profile, random, ball) {
    const power = powerFor(line.dCue, line.dTarget, line.cos);
    return {
        command: makeCommand(line.dx, line.dy, power, 0, cuePlace, { noiseDeg: profile.noise, powerNoise: profile.powerNoise, random }),
        meta: { ball, pocket: line.pocket, power }
    };
}

// 物理で試して選ぶ
function search(game, seat, balls, cue, cuePlace, low, lines, shaker, targets, group) {
    const target = balls[low];
    const eight = game.variant === 'eight';
    const candidates = [];
    const addLine = (line, spins, extra, ball) => {
        const base = powerFor(line.dCue, line.dTarget, line.cos);
        const powers = [base];
        for (const e of extra) powers.push(Math.min(100, base + e));
        for (const power of powers) for (const spin of spins) candidates.push({ dx: line.dx, dy: line.dy, power, spin, ball, pocket: line.pocket });
    };
    lines.slice(0, 5).forEach(line => addLine(line, [0, 1, -1], [-10, 12, 28], line.ball));
    // 9番を、最小のボールで押し込む組み合わせ
    const snooker = game.variant === 'snooker';
    if (!eight && !snooker && low !== 9 && !balls[9].out) {
        comboLines(balls, cue, target, balls[9]).slice(0, 3).forEach(line => addLine(line, [0, 1, -1], [-10, 12, 28], 9));
    }
    // 入れられる線がなければ、最小のボールへ当てる（当て所を振る。クッションを経由する手も）。相手に打ちにくい所へ止める
    if (!lines.length) for (const id of eight || snooker ? nearest(balls, cue, targets).slice(0, 3) : [low]) {
        const t = balls[id];
        const aims = [];
        const base = unit(t.x - cue.x, t.y - cue.y);
        if (base) {
            for (const off of [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9]) {
                const d = unit(t.x - cue.x - base.dy * off * 2 * R, t.y - cue.y + base.dx * off * 2 * R);
                if (d) aims.push(d);
            }
        }
        // クッションで跳ね返してから当てる（的球を、クッションの線について折り返した点を狙う）
        const mirrors = [[2 * R - t.x, t.y], [2 * (TABLE_W - R) - t.x, t.y], [t.x, 2 * R - t.y], [t.x, 2 * (TABLE_H - R) - t.y]];
        for (const [mx, my] of mirrors) {
            const d = unit(mx - cue.x, my - cue.y);
            if (d) aims.push(d);
        }
        for (const d of aims) for (const power of [22, 40, 65]) for (const spin of [0, -1]) candidates.push({ dx: d.dx, dy: d.dy, power, spin, ball: id, pocket: null });
    }
    let best = null;
    for (const c of candidates) {
        const result = simulate(balls, { dx: c.dx, dy: c.dy, power: c.power, spin: c.spin });
        const score = snooker ? scoreSnooker(balls, result, game.state.onColour) : eight ? scoreEight(balls, result, group) : scoreResult(balls, result, low);
        if (!best || score > best.score) best = { c, score };
    }
    if (!best) return { command: safeCommand(balls, cue, low, 30, 0, cuePlace, shaker), meta: { ball: low, pocket: null } };
    const c = best.c;
    return { command: makeCommand(c.dx, c.dy, c.power, c.spin, cuePlace, shaker), meta: { ball: c.ball, pocket: c.pocket, power: c.power } };
}

// 打った結果の良さ（高いほどよい）
function scoreResult(balls0, result, low) {
    const potted = result.potted.filter(id => id !== 0);
    const cuePotted = result.potted.includes(0);
    const foul = result.firstContact === null || result.firstContact !== low || cuePotted;
    if (foul) return -500;
    if (potted.includes(9)) return 10000;
    const cueAfter = result.balls[0];
    if (potted.length) {
        const next = lowestBall(result.balls);
        return 200 + 15 * potted.length + 120 * positionEase(result.balls, cueAfter, next);
    }
    // 落とせなかった：相手が最小のボールを入れにくいほどよい
    const next = lowestBall(result.balls);
    return -5 - 150 * positionEase(result.balls, cueAfter, next);
}

// スヌーカーの、打った結果の良さ
function scoreSnooker(balls0, result, onColour) {
    const judged = judgeSnooker(balls0, onColour, result);
    if (judged.foul) return -500 - 20 * judged.penalty;
    const after = result.balls.map((b, id) => ({ id, ...b }));
    for (const id of judged.respot) after[id].out = true; // 戻る場所は読まず、次の狙いから外すだけ
    const next = snookerTargets(after, judged.onColour).filter(id => !after[id].out);
    const ease = bestEase(after, result.balls[0], next);
    if (judged.keep) return 200 + 20 * judged.points + 120 * ease;
    // 落とせなかった：相手が入れにくく、当てた球の点が高いほどよい
    return -5 - 150 * ease + snookerValue(result.firstContact);
}

// エイトボールの、打った結果の良さ
function scoreEight(balls0, result, group) {
    const judged = judgeEight(balls0, group, false, result);
    if (judged.outcome) return judged.outcome === 'win' ? 10000 : -10000;
    if (judged.foul) return -500;
    const mine = group ?? judged.assign;
    const cueAfter = result.balls[0];
    const after = result.balls.map((b, id) => ({ id, ...b }));
    if (judged.keep) {
        const own = result.potted.filter(id => groupOf(id) === mine).length;
        return 200 + 40 * own + 120 * bestEase(after, cueAfter, eightTargets(after, mine));
    }
    // 交代：相手が入れにくいほどよい。相手の球を落とすのは損
    const theirs = mine === 'solid' ? 'stripe' : mine === 'stripe' ? 'solid' : null;
    const gave = result.potted.filter(id => groupOf(id) === theirs).length;
    return -5 - 60 * gave - 150 * bestEase(after, cueAfter, eightTargets(after, theirs));
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(game, seat, profile, cpuRandom(game, seat)).command;
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || game.state.current !== seat) return false;
    const command = chooseCpuCommand(game, seat, profile);
    return game.applyCommand(seat, command);
}

// ヒント：自分の番なら、つよいと同じ読み（ぶれなし）での手。状態は変えない
export function suggest(game, seat) {
    return suggestDetail(game, seat)?.command ?? null;
}

// ヒントと、その説明の材料（狙うボール・ポケット・強さ）
export function suggestDetail(game, seat) {
    if (game.isOver() || game.state.current !== seat) return null;
    const { command, meta } = decide(game, seat, { ...PROFILES.strong, noise: 0, powerNoise: 0 }, null);
    return { command, ball: meta.ball, pocket: meta.pocket, power: command.power };
}
