/**
 * シュート練習のルール（DOM に触れない）。60 分の 1 秒の固定の刻みで球を動かすので、画面の速さに左右されない
 * 座標は m。輪の中心が (0, 3.05, 0)、板は z = -0.36 の面。投げる人は z の正の側
 * 操作（applyCommand）：{ type: 'shot', power（0〜1000）, aim（左右の向き。ラジアンの1000倍、右が正） }
 */

import { nextRandom } from './random.js';
import { cpuShot } from './cpu-player.js';
import { sin, cos, tan, hypot } from './det-math.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const MODES = ['solo', 'versus'];
// assist：ねらいと強さを理想へ寄せる割合 / guide：球の道を見せる長さ / target：ひとりで勝ちになる点
export const RULES = {
    easy: { assist: 0.77, guide: 0.75, target: 8 },
    normal: { assist: 0.6, guide: 0.35, target: 9 },
    strong: { assist: 0.4, guide: 0, target: 10 }
};
// 投げる場所：[距離, 角度（度。左が負）]
export const SPOTS = [[3, 0], [3.6, -35], [3.6, 35], [4.4, -55], [4.4, 55], [5, 0], [5.6, -40], [5.6, 40], [6.3, -20], [6.8, 0]];
export const RIM = { y: 3.05, r: 0.23, tube: 0.015 };
export const BALL = 0.12;
export const BOARD = { z: -0.36, half: 0.9, low: 2.9, high: 3.95 };
export const RELEASE = 2;
const GRAVITY = 9.8;
const ELEVATION = 59 * Math.PI / 180;
export const SPEED = { min: 5, range: 5.5 };
const AFTER = 40;
const CPU_WAIT = 45;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeMode = (mode) => (MODES.includes(mode) ? mode : 'solo');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 場所の向き。f：ゴールへ向かう向き、r：その右
export function spotOf(index) {
    const [dist, deg] = SPOTS[index];
    const a = deg * Math.PI / 180;
    return {
        dist, deg,
        x: dist * sin(a), z: dist * cos(a),
        f: { x: -sin(a), z: -cos(a) },
        r: { x: cos(a), z: -sin(a) }
    };
}

// 輪の真ん中へ届く速さと、そのときの強さ（0〜1）
export function idealSpeed(to) {
    const dist = to + 0.05;     // 手前の輪に触れないよう、少し奥をねらう
    const rise = dist * tan(ELEVATION) - (RIM.y - RELEASE);
    return Math.sqrt(GRAVITY * dist * dist / (2 * cos(ELEVATION) * cos(ELEVATION) * rise));
}
export const idealPower = (index) => (idealSpeed(SPOTS[index][0]) - SPEED.min) / SPEED.range;

// 投げた直後の球。assist：理想へ寄せる割合
export function launch(index, power, aim, assist = 0) {
    const s = spotOf(index);
    const ideal = idealSpeed(s.dist);
    const v = ideal + (SPEED.min + clamp(power, 0, 1) * SPEED.range - ideal) * (1 - assist);
    const yaw = aim * (1 - assist);
    const flat = v * cos(ELEVATION);
    return {
        x: s.x, y: RELEASE, z: s.z,
        vx: flat * (s.f.x * cos(yaw) + s.r.x * sin(yaw)),
        vy: v * sin(ELEVATION),
        vz: flat * (s.f.z * cos(yaw) + s.r.z * sin(yaw)),
        t: 0, touched: false, made: false, done: false
    };
}

// 球を1刻み進める。戻り値：このあいだに起きたこと（'rim'・'board'・'made'・'floor'）
export function moveBall(ball) {
    const events = [];
    const dt = 1 / FPS / 4;
    for (let i = 0; i < 4 && !ball.done; i++) {
        const py = ball.y;
        const pz = ball.z;
        ball.vy -= GRAVITY * dt;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        ball.z += ball.vz * dt;
        const face = BOARD.z + BALL;
        if (pz >= face && ball.z < face && Math.abs(ball.x) < BOARD.half && ball.y > BOARD.low && ball.y < BOARD.high) {
            ball.z = face;
            ball.vz = -ball.vz * 0.6;
            ball.vx *= 0.85;
            ball.touched = true;
            events.push('board');
        }
        const flat = hypot(ball.x, ball.z);
        if (flat > 1e-6) {
            const nx = ball.x - ball.x / flat * RIM.r;
            const ny = ball.y - RIM.y;
            const nz = ball.z - ball.z / flat * RIM.r;
            const d = hypot(nx, ny, nz);
            const near = BALL + RIM.tube;
            if (d < near && d > 1e-6) {
                const [ux, uy, uz] = [nx / d, ny / d, nz / d];
                const into = ball.vx * ux + ball.vy * uy + ball.vz * uz;
                if (into < 0) {
                    ball.vx -= 1.55 * into * ux;
                    ball.vy -= 1.55 * into * uy;
                    ball.vz -= 1.55 * into * uz;
                    ball.touched = true;
                    if (into < -0.6) events.push('rim');
                }
                ball.x += ux * (near - d);
                ball.y += uy * (near - d);
                ball.z += uz * (near - d);
            }
        }
        if (!ball.made && py >= RIM.y && ball.y < RIM.y && hypot(ball.x, ball.z) < RIM.r - 0.03) {
            ball.made = true;
            // 網が勢いを止める
            ball.vx *= 0.2;
            ball.vz *= 0.2;
            ball.vy *= 0.5;
            events.push('made');
        }
        if (ball.y < BALL) {
            ball.done = true;
            events.push('floor');
        }
    }
    if (++ball.t > 300) ball.done = true;
    return events;
}

export const pointsOf = (ball, index) => (ball.made ? (ball.touched ? 2 : 3) + (SPOTS[index][0] >= 6 ? 1 : 0) : 0);

export function createGame({ level = 'normal', seed = 1, mode = 'solo' } = {}) {
    return {
        version: 1, level: normalizeLevel(level), mode: normalizeMode(mode), seed: seed >>> 0, cpuRng: (seed ^ 0x6c8e9cf5) >>> 0,
        phase: 'play', frame: 0, sub: 'aim', wait: 0, shot: 0, turn: 0, ball: null, score: [0, 0], shots: [[], []],
        lastPower: null, log: []
    };
}

export function cpuRandom(state) {
    const r = nextRandom(state.cpuRng);
    state.cpuRng = r.state;
    return r.value;
}

function throwBall(state, power, aim, assist, emit) {
    state.ball = launch(state.shot, power, aim, assist);
    state.sub = 'fly';
    emit?.({ type: 'shot', seat: state.turn });
}

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || state.sub !== 'aim' || command?.type !== 'shot') return false;
    const { power, aim } = command;
    if (!Number.isInteger(power) || power < 0 || power > 1000 || !Number.isInteger(aim) || Math.abs(aim) > 1000) return false;
    state.log.push([state.frame, power, aim]);
    state.lastPower = power / 1000;
    throwBall(state, power / 1000, aim / 1000, RULES[state.level].assist, emit);
    return true;
}

function nextTurn(state, emit) {
    state.ball = null;
    if (state.mode === 'versus' && state.turn === 0) state.turn = 1;
    else {
        state.turn = 0;
        state.shot++;
    }
    if (state.shot >= SPOTS.length) {
        state.shot = SPOTS.length - 1;
        state.phase = 'over';
        emit?.({ type: 'over' });
        return;
    }
    state.sub = state.turn === 1 ? 'cpu' : 'aim';
    state.wait = CPU_WAIT;
    emit?.({ type: 'turn', seat: state.turn });
}

export function step(state, emit) {
    if (state.phase !== 'play' || state.sub === 'aim') return;
    state.frame++;
    if (state.sub === 'cpu') {
        if (--state.wait > 0) return;
        const { power, aim } = cpuShot(state);
        throwBall(state, power, aim, 0, emit);
        return;
    }
    if (state.sub === 'after') {
        if (state.ball && !state.ball.done) moveBall(state.ball);
        if (--state.wait <= 0) nextTurn(state, emit);
        return;
    }
    const events = moveBall(state.ball);
    for (const type of events) emit?.({ type });
    if (state.ball.made || state.ball.done) {
        const points = pointsOf(state.ball, state.shot);
        state.score[state.turn] += points;
        state.shots[state.turn].push(points);
        state.sub = 'after';
        state.wait = AFTER;
        emit?.({ type: 'result', seat: state.turn, points, clean: state.ball.made && !state.ball.touched });
    }
}

export const outcomeOf = (state) => ({
    score: state.score[0],
    won: state.mode === 'versus' ? state.score[0] > state.score[1] : state.score[0] >= RULES[state.level].target,
    draw: state.mode === 'versus' && state.score[0] === state.score[1]
});

export function replay({ level, seed, mode }, log, frames) {
    const state = createGame({ level, seed, mode });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame && state.sub === 'aim') {
            const [, power, aim] = log[at++];
            applyCommand(state, { type: 'shot', power, aim });
        }
        if (state.frame >= frames || state.phase !== 'play' || state.sub === 'aim') return state;
        step(state);
    }
}

export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || !MODES.includes(saved.mode)) return null;
    if (![saved.cpuRng, saved.frame, saved.wait, saved.shot, saved.turn].every(Number.isFinite) || !SPOTS[saved.shot]) return null;
    if (!['aim', 'fly', 'after', 'cpu'].includes(saved.sub) || (saved.sub === 'fly' && !saved.ball)) return null;
    if (![saved.score, saved.shots, saved.log].every(Array.isArray)) return null;
    return JSON.parse(JSON.stringify(saved));
}
