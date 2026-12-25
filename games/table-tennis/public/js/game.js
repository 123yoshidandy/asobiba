/**
 * 卓球のルール（DOM に触れない）。席0は手前、席1は向こう。1人で遊ぶときは、席1が CPU
 * オンライン対戦（state.online）では state.players の isCPU で CPU の席を決め、人の打ち返しは通信の遅れの分（state.grace）だけ待つ
 * 60 分の 1 秒の固定の刻みで進める。球は「打った所・はねる所・相手の打点」を時間で結ぶので、画面の速さに左右されない
 * 操作（applyCommand）：
 *   { type: 'move', x }                       ラケットの位置（-100〜100）
 *   { type: 'swing', x, aim, power, cut }     指ではじいた1回。aim：左右の向き（-100〜100）、power：速さ（0〜100）、cut：下へはじいた（下回転）
 * 打つ間合い（球が打点に来る刻みの前後）と回転で、返る所が決まる
 *
 * ダブルス（state.doubles。端末の中の対戦だけ）：席0は自分、2は相棒（CPU）、1・3は相手の CPU。組は 席 % 2（flight.hitter と points は組の番号）
 * 打つ順は、サーブした人 → 受ける人 → サーブした人の相棒 → 受ける人の相棒。サーブは2本ごとに、前の受ける人へ移る
 * サーブは右半分どうしの斜め（はみ出す向きは、入る側に寄せる）。state.hits はこのラリーで打たれた回数
 */

import { nextRandom } from './random.js';
import { cpuMove, cpuPlan } from './cpu-player.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const POINTS = 7;            // 先に取った方の勝ち（2点差。11点で打ち切り）
export const CAP = 11;
// window：打てる刻みの幅（前後） / reach：ラケットの届く幅（台の半分を 1） / spin：回転が返球にうつる強さ / pace：球の速さの倍率
export const RULES = {
    easy: { window: 20, reach: 0.8, spin: 0.25, pace: 1.3, scatter: 0.3 },
    normal: { window: 13, reach: 0.5, spin: 0.8, pace: 1, scatter: 0.6 },
    strong: { window: 11, reach: 0.42, spin: 1, pace: 0.9, scatter: 0.7 }
};
const SERVE_WAIT = 50;
const POINT_WAIT = 70;
const WHIFF = 18;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const isBot = (state, seat) => (state.players ? Boolean(state.players[seat]?.isCPU) : state.doubles ? seat !== 0 : seat === 1);

export const teamOf = (seat) => seat % 2;
// ダブルスの打つ順（はじめにサーブする組から）
const orderOf = (state) => [state.server, 1 - state.server, state.server + 2, 3 - state.server];
// 次に打つ席（サーブの前はサーブする人）
export function turnSeat(state) {
    if (state.doubles) return orderOf(state)[(Math.floor((state.points[0] + state.points[1]) / 2) + state.hits) % 4];
    return state.sub === 'serve' ? serverOf(state) : 1 - state.flight.hitter;
}

function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

export function createGame({ level = 'normal', seed = 1, doubles = false } = {}) {
    const state = {
        version: 1, level: normalizeLevel(level), seed: seed >>> 0, rng: seed >>> 0, cpuRng: (seed ^ 0x5bd1e995) >>> 0,
        phase: 'play', frame: 0, sub: 'serve', wait: SERVE_WAIT, server: seed & 1, points: [0, 0], rallies: 0, longest: 0,
        flight: null, racket: [0, 0], cool: 0, plan: null, last: null, log: []
    };
    if (doubles) Object.assign(state, { doubles: true, hits: 0, racket: [0.45, -0.45, -0.45, 0.45] });
    return state;
}

// 指のはじき（px と ミリ秒）を、打ち方に変える。上へは前回転（ドライブ）、下へは下回転（カット）。遅すぎる動きは打たない
export function strokeFrom(dx, dy, ms) {
    const length = Math.hypot(dx, dy);
    const speed = length / Math.max(16, ms);
    // ほぼ横の動きは、構えを直しただけとして打たない
    if (length < 24 || speed < 0.25 || Math.abs(dy) < Math.max(16, Math.abs(dx) * 0.35)) return null;
    return {
        aim: Math.round(clamp(dx / Math.max(Math.abs(dy), length * 0.5), -1, 1) * 100),
        power: Math.round(clamp((speed - 0.25) / 1.75, 0, 1) * 100),
        cut: dy > 0
    };
}

/**
 * 返る球を決める（乱数は jitter として受け取る）
 *   stroke：{ aim, power, cut } / timing：打点からのずれ（-1 早い〜1 遅い） / spinIn：来た球の回転（1 前回転〜-1 下回転）
 * 戻り値：{ x, depth（ネットから相手の端までの割合）, spin, side, tb, t2, fault: null|'net'|'out' }
 * 来た球が前回転なら長くなりやすく（弱く打つ）、下回転なら落ちやすい（強く打つ）
 */
export function computeShot({ aim, power, cut }, { timing = 0, spinIn = 0, level = 'normal', jitter = [0, 0], serve = false, diagonal = null }) {
    const rule = RULES[normalizeLevel(level)];
    const p = clamp(power / 100, 0, 1);
    let depth = cut ? 0.34 + 0.36 * p : 0.46 + 0.4 * p;
    depth += spinIn * rule.spin * 0.34;
    depth += Math.abs(timing) * p * 0.22 * rule.scatter + jitter[0] * rule.scatter * (0.04 + 0.1 * Math.abs(timing));
    let x = aim / 100 * 0.78 + timing * 0.34 * rule.scatter + jitter[1] * rule.scatter * (0.04 + 0.12 * p);
    if (serve) {
        depth = clamp(depth, 0.3, 0.92);
        x = clamp(x, -0.92, 0.92);
        // ダブルス：打つ組（diagonal）から見て斜めの、相手の右半分へ
        if (diagonal === 0) x = clamp(x, -0.92, -0.08);
        if (diagonal === 1) x = clamp(x, 0.08, 0.92);
    }
    const fault = depth < 0.12 ? 'net' : depth > 1 || Math.abs(x) > 1 ? 'out' : null;
    const spin = (cut ? -1 : 1) * (0.25 + 0.75 * p);
    const side = aim / 100 * p;
    // はねるまでと、はねてから打点まで。前回転は、はねたあと速くなる
    const tb = Math.round((cut ? 56 - 14 * p : 52 - 24 * p) * rule.pace);
    const t2 = Math.round((34 - 9 * p) * (1 - 0.3 * spin) * rule.pace);
    return { x: clamp(x, -1.2, 1.2), depth: clamp(depth, 0.05, 1.15), spin, side, tb: Math.max(16, tb), t2: Math.max(14, t2), fault };
}

// はねたあとの横の曲がりを足した、打点での横の位置
export const endX = (flight) => clamp(flight.x1 + (flight.x1 - flight.x0) * 0.3 + flight.side * 0.28, -1.15, 1.15);
export const arrivalOf = (flight) => flight.tb + flight.t2;

// 球の位置。u：手前の端 0 〜 向こうの端 1（打点は端の少し外） / h：高さ（0〜1）
export function ballAt(flight, t = flight.t) {
    const from = flight.hitter === 0 ? -0.06 : 1.06;
    const bounce = flight.hitter === 0 ? 0.5 + flight.depth * 0.5 : 0.5 - flight.depth * 0.5;
    const to = flight.hitter === 0 ? 1.06 : -0.06;
    if (t <= flight.tb) {
        const k = t / flight.tb;
        return { x: flight.x0 + (flight.x1 - flight.x0) * k, u: from + (bounce - from) * k, h: 0.5 * (1 - k) + Math.sin(Math.PI * k) * (flight.spin < 0 ? 0.55 : 0.75) };
    }
    const k = (t - flight.tb) / flight.t2;
    const xEnd = endX(flight);
    return { x: flight.x1 + (xEnd - flight.x1) * k, u: bounce + (to - bounce) * k, h: Math.max(0, Math.sin(Math.PI * Math.min(1, k * 0.75)) * (flight.spin < 0 ? 0.55 : 0.4)) };
}

function launch(state, seat, x0, stroke, context, emit) {
    const jitter = [random(state) * 2 - 1, random(state) * 2 - 1];
    const shot = computeShot(stroke, { ...context, level: state.level, jitter });
    if (state.doubles) state.hits++;
    state.flight = { hitter: teamOf(seat), t: 0, x0, x1: shot.x, depth: shot.depth, spin: shot.spin, side: shot.side, tb: shot.tb, t2: shot.t2, fault: shot.fault };
    state.sub = 'rally';
    state.plan = null;
    state.rallies++;
    state.longest = Math.max(state.longest, state.rallies);
    emit?.({ type: 'hit', seat, spin: shot.spin });
}

function point(state, seat, reason, emit) {
    state.points[seat]++;
    state.last = { seat, reason };
    state.sub = 'point';
    state.wait = POINT_WAIT;
    state.flight = null;
    state.plan = null;
    state.rallies = 0;
    if (state.doubles) state.hits = 0;
    emit?.({ type: 'point', seat, reason });
    const [a, b] = state.points;
    const top = Math.max(a, b);
    if ((top >= POINTS && Math.abs(a - b) >= 2) || top >= CAP) {
        state.phase = 'over';
        emit?.({ type: 'over' });
    }
}

// サーブは2本ずつで交代する
export const serverOf = (state) => (state.server + Math.floor((state.points[0] + state.points[1]) / 2)) % 2;

// 打てる球かを見て打つ。人は applyCommand から、CPU は考えから呼ぶ
// at：打った人が見ていた球の刻み（オンラインで、遅れて届いた打ち返しの間合いを測る）
function swing(state, seat, x, stroke, emit, at = null) {
    if (state.sub === 'serve') {
        if (turnSeat(state) !== seat || state.wait > 0) return false;
        if (!state.doubles) launch(state, seat, x, stroke, { serve: true }, emit);
        else {
            // 自分の組の右半分から出す
            const from = teamOf(seat) === 0 ? Math.max(0.1, x) : Math.min(-0.1, x);
            launch(state, seat, from, stroke, { serve: true, diagonal: teamOf(seat) }, emit);
        }
        return true;
    }
    const f = state.flight;
    if (state.sub !== 'rally' || !f || f.hitter === teamOf(seat) || f.fault || (state.doubles && turnSeat(state) !== seat)) return false;
    const rule = RULES[state.level];
    const off = (at ?? f.t) - arrivalOf(f);
    if (off < -rule.window || off > rule.window || Math.abs(endX(f) - x) > rule.reach) {
        emit?.({ type: 'whiff', seat, why: off < -rule.window ? 'early' : off > rule.window ? 'late' : 'far' });
        return false;
    }
    launch(state, seat, endX(f), stroke, { timing: off / rule.window, spinIn: f.spin }, emit);
    return true;
}

export function applyCommand(state, command, emit, seat = 0) {
    if (state.phase !== 'play' || !command) return false;
    const { type, x } = command;
    if (!Number.isInteger(x) || x < -100 || x > 100) return false;
    if (type === 'move') {
        if (state.racket[seat] === x / 100) return false;
        state.racket[seat] = x / 100;
        if (!state.online) state.log.push([state.frame, x]);
        return true;
    }
    if (type !== 'swing') return false;
    // ダブルス：自分の打つ順でないはじきは、何もしない（打ち直しの待ちも付けない）
    if (state.doubles && (state.sub === 'point' || turnSeat(state) !== seat)) return false;
    const { aim, power, cut } = command;
    if (!Number.isInteger(aim) || Math.abs(aim) > 100 || !Number.isInteger(power) || power < 0 || power > 100 || typeof cut !== 'boolean') return false;
    const cool = seat === 0 ? 'cool' : 'cool2';
    if (state[cool] > 0) return false;
    state.racket[seat] = x / 100;
    state[cool] = WHIFF;
    if (!state.online) state.log.push([state.frame, x, aim, power, cut ? 1 : 0]);
    swing(state, seat, x / 100, { aim, power, cut }, emit, command.at ?? null);
    return true;
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (state.cool > 0) state.cool--;
    if (state.cool2 > 0) state.cool2--;
    if (state.sub === 'point') {
        if (--state.wait <= 0) {
            state.sub = 'serve';
            state.wait = SERVE_WAIT;
        }
        return;
    }
    for (let seat = 0; seat < state.racket.length; seat++) if (isBot(state, seat)) cpuMove(state, seat);
    if (state.sub === 'serve') {
        const seat = turnSeat(state);
        if (state.wait > 0) state.wait--;
        else if (isBot(state, seat)) {
            state.plan ??= cpuPlan(state, undefined, seat);
            if (--state.plan.delay <= 0) swing(state, seat, state.racket[seat], state.plan.stroke, emit);
        }
        return;
    }
    const f = state.flight;
    f.t++;
    if (f.t === f.tb && !f.fault) emit?.({ type: 'bounce' });
    if (f.fault) {
        if (f.t >= f.tb) point(state, 1 - f.hitter, f.fault, emit);
        return;
    }
    const receiver = turnSeat(state);
    const bot = isBot(state, receiver);
    if (bot) {
        state.plan ??= cpuPlan(state, undefined, receiver);
        if (!state.plan.miss && f.t === arrivalOf(f) + state.plan.offset) swing(state, receiver, state.racket[receiver], state.plan.stroke, emit);
    }
    const late = RULES[state.level].window + (bot ? 0 : state.grace ?? 0);
    if (state.flight === f && f.t > arrivalOf(f) + late) point(state, f.hitter, 'miss', emit);
}

export const outcomeOf = (state) => ({ score: state.points[0], won: state.points[0] > state.points[1] });

// 記録（[刻み, x] か [刻み, x, aim, power, cut]）を、同じ刻みで入れ直す
export function replay({ level, seed, doubles }, log, frames) {
    const state = createGame({ level, seed, doubles });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, x, aim, power, cut] = log[at++];
            applyCommand(state, aim === undefined ? { type: 'move', x } : { type: 'swing', x, aim, power, cut: cut === 1 });
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (![saved.rng, saved.cpuRng, saved.frame, saved.wait, saved.server].every(Number.isFinite)) return null;
    if (!['serve', 'rally', 'point'].includes(saved.sub) || (saved.sub === 'rally' && !saved.flight)) return null;
    if (![saved.points, saved.racket, saved.log].every(Array.isArray)) return null;
    if (saved.doubles && (!Number.isInteger(saved.hits) || saved.racket.length !== 4)) return null;
    return JSON.parse(JSON.stringify(saved));
}
