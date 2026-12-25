/**
 * ビーチバレーのルール（DOM に触れない）。横から見た1対1で、席0は左、席1は右。1人で遊ぶときは、席1が CPU
 * 60 分の 1 秒の固定の刻みで進め、計算は四則と平方根だけ。シードと操作の記録から、同じ試合を作り直せる
 * 座標は横 360・縦 300（下が正）。h は足元の地面からの高さ
 * 操作（applyCommand(state, command, emit, seat)）：
 *   { type: 'move', x }     自分のコートの中の行き先（0〜100。画面の左から右）
 *   { type: 'jump' }        跳ぶ
 *   { type: 'swing' }       打つ（サーブ・強打・返球）
 */

import { cpuStep } from './cpu-player.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const WIDTH = 360;
export const HEIGHT = 300;
export const GROUND = 266;
export const NET = 180;
export const NET_TOP = GROUND - 96;
export const LINE_LEFT = 24;
export const LINE_RIGHT = 336;
export const BALL_R = 9;
export const BODY = 46;             // 打つ所（肩から上）の、足元からの高さ
export const REACH = 29;            // 打つ所とボールの中心が、これより近ければ当たる
export const SWING_REACH = 40;      // 腕を振っている間は、少し遠くまで届く
export const BALL_G = 0.2;
export const BODY_G = 0.45;
export const JUMP_V = 9;
export const SPEED = 3.1;

export const POINTS = 7;            // 先に取った方の勝ち（2点差。CAP 点で打ち切り）
export const CAP = 11;
export const MAX_TOUCHES = 3;       // 続けて触れてよい数
export const MAX_CROSSES = 16;      // 1回のラリーで、ネットを越える数の上限
const SWING_TIME = 16;
const SWING_COOL = 28;
const TOUCH_COOL = 16;
const SERVE_LIMIT = 180;            // サーブをこの刻みだけ打たないと、自動で打つ
const POINT_WAIT = 75;
const RALLY_LIMIT = 3600;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const sideOf = (x) => (x < NET ? 0 : 1);
export const isBot = (state, seat) => !state.two && seat === 1;
/** ネットへ向かう向き */
export const forward = (seat) => (seat === 0 ? 1 : -1);
/** 自分のコートで動ける範囲 */
export const bounds = (seat) => (seat === 0 ? [8, NET - 28] : [NET + 28, WIDTH - 8]);
/** 相手のコートの、ネットからの深さ（0＝ネット、1＝線）の位置 */
export const depthX = (seat, depth) => NET + forward(seat) * depth * (LINE_RIGHT - NET);

const newPlayer = (seat) => {
    const x = seat === 0 ? 92 : WIDTH - 92;
    return { x, target: x, h: 0, vy: 0, swing: 0, swingCool: 0, touchCool: 0 };
};

export function createGame({ level = 'normal', seed = 1, two = false } = {}) {
    const state = {
        version: 1, level: normalizeLevel(level), seed: seed >>> 0, two: Boolean(two),
        cpuRng: (seed ^ 0x5bd1e995) >>> 0, plan: null,
        phase: 'play', frame: 0, sub: 'serve', wait: 0, server: seed & 1, points: [0, 0], winner: null,
        players: [newPlayer(0), newPlayer(1)], ball: { x: 0, y: 0, vx: 0, vy: 0 },
        touches: { side: null, n: 0 }, lastHit: null, hits: 0, crosses: 0, rally: 0, longest: 0, log: []
    };
    holdBall(state);
    return state;
}

function holdBall(state) {
    const p = state.players[state.server];
    state.ball = { x: p.x + forward(state.server) * 12, y: GROUND - 92 - p.h, vx: 0, vy: 0 };
}

/**
 * from から frames 刻みで (tx, ty) に届く速さ。ネットを越えるときに引っかかるなら、ゆっくり高い山にする
 */
export function arc(from, tx, ty, frames) {
    let t = frames;
    for (let i = 0; i < 24; i++) {
        const vx = (tx - from.x) / t;
        const vy = (ty - from.y - BALL_G * t * (t + 1) / 2) / t;
        if (sideOf(from.x) === sideOf(tx)) return { vx, vy };
        // ボールの手前の端がネットに届くときの高さを見る
        const n = Math.max(0, (NET - (vx > 0 ? BALL_R : -BALL_R) - from.x) / vx);
        const y = from.y + vy * n + BALL_G * n * (n + 1) / 2;
        if (y < NET_TOP - BALL_R + 2) return { vx, vy };
        t += 6;
    }
    return { vx: (tx - from.x) / t, vy: (ty - from.y - BALL_G * t * (t + 1) / 2) / t };
}

/** ボールを1刻み進める（ネットと地面まで。人との当たりは見ない）。CPU の先読みもこれを使う */
export function moveBall(ball) {
    ball.vy += BALL_G;
    ball.x += ball.vx;
    ball.y += ball.vy;
    // ネット：地面から上端までの縦の線との当たり
    const cy = clamp(ball.y, NET_TOP, GROUND);
    const dx = ball.x - NET;
    const dy = ball.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= BALL_R * BALL_R) return false;
    const d = Math.sqrt(d2);
    const nx = d > 0 ? dx / d : (ball.vx > 0 ? -1 : 1);
    const ny = d > 0 ? dy / d : 0;
    ball.x = NET + nx * BALL_R;
    ball.y = cy + ny * BALL_R;
    const dot = ball.vx * nx + ball.vy * ny;
    if (dot < 0) {
        ball.vx = (ball.vx - 1.4 * dot * nx) * 0.75;
        ball.vy = (ball.vy - 1.4 * dot * ny) * 0.75;
    }
    // 上端の真上には止まらない
    if (cy === NET_TOP && Math.abs(ball.vx) < 0.4) ball.vx = ball.x >= NET ? 0.5 : -0.5;
    return true;
}

/** 腕を振ったサーブを打つ。後ろに下がって打つほど、深く入る */
function serve(state, emit) {
    const seat = state.server;
    const p = state.players[seat];
    const back = clamp((NET - p.x) * forward(seat) / (NET - LINE_LEFT), 0, 1.1);
    const tx = depthX(seat, 0.25 + 0.62 * back);
    Object.assign(state.ball, arc(state.ball, tx, GROUND - BALL_R, 80));
    p.swing = SWING_TIME;
    p.swingCool = SWING_COOL;
    p.touchCool = TOUCH_COOL;
    state.sub = 'rally';
    state.lastHit = seat;
    state.hits++;
    state.touches = { side: seat, n: 1 };
    emit?.({ type: 'hit', seat, kind: 'serve' });
}

function point(state, winner, reason, emit) {
    state.points[winner]++;
    state.longest = Math.max(state.longest, state.hits);
    const [a, b] = state.points;
    emit?.({ type: 'point', seat: winner, reason });
    if (Math.max(a, b) >= CAP || (Math.max(a, b) >= POINTS && Math.abs(a - b) >= 2)) {
        state.phase = 'over';
        state.winner = a > b ? 0 : 1;
        return;
    }
    state.server = winner;
    state.sub = 'point';
    state.wait = POINT_WAIT;
}

/** ボールが選手に当たった */
function touch(state, seat, emit) {
    const p = state.players[seat];
    const ball = state.ball;
    const dir = forward(seat);
    const n = state.touches.side === seat ? state.touches.n + 1 : 1;
    if (n > MAX_TOUCHES) {
        point(state, 1 - seat, 'touches', emit);
        return;
    }
    state.touches = { side: seat, n };
    state.lastHit = seat;
    state.hits++;
    p.touchCool = TOUCH_COOL;
    // ボールが体より前（ネット側）にあるほど正
    const off = clamp((ball.x - p.x) * dir, -40, 40);
    const top = GROUND - BODY;
    let kind;
    if (p.swing > 0) {
        p.swing = 0;
        if (p.h > 0 && ball.y < NET_TOP - 4) {
            // 強打：前で打つほど手前に落ち、後ろで打つほど深い（深すぎると外）
            Object.assign(ball, arc(ball, depthX(seat, 0.58 - off / 56), GROUND - BALL_R, 19));
            kind = 'spike';
        } else {
            Object.assign(ball, arc(ball, depthX(seat, 0.6 - off / 70), GROUND - BALL_R, 62));
            kind = 'send';
        }
    } else if (p.h > 0 && Math.abs(NET - p.x) < 52 && ball.vx * dir < -0.8) {
        ball.vx = -ball.vx * 0.55;
        ball.vy = 0.6;
        kind = 'block';
    } else if (n === MAX_TOUCHES) {
        Object.assign(ball, arc(ball, depthX(seat, clamp(0.55 - off / 90, 0.15, 0.9)), GROUND - BALL_R, 78));
        kind = 'over';
    } else {
        // 受ける：少し前へ、高く上げる。当たった所が前なら前へ、後ろなら後ろへ流れる
        const [lo, hi] = bounds(seat);
        // 強い球は、受けが乱れやすい
        const wild = ball.vx * ball.vx + ball.vy * ball.vy > 36 ? 3.4 : 1.3;
        const tx = clamp(p.x + dir * (22 + off * wild), lo - 30, hi + 26);
        Object.assign(ball, arc(ball, tx, top - 8, 64));
        kind = 'pass';
    }
    emit?.({ type: 'hit', seat, kind });
}

function movePlayer(state, seat) {
    const p = state.players[seat];
    const speed = state.plan && isBot(state, seat) ? state.plan.speed * SPEED : SPEED;
    p.x += clamp(p.target - p.x, -speed, speed);
    if (p.h > 0 || p.vy > 0) {
        p.h += p.vy;
        p.vy -= BODY_G;
        if (p.h <= 0) {
            p.h = 0;
            p.vy = 0;
        }
    }
    if (p.swing > 0) p.swing--;
    if (p.swingCool > 0) p.swingCool--;
    if (p.touchCool > 0) p.touchCool--;
}

// 操作を当てる（人は applyCommand から、CPU は cpuStep から）
function act(state, seat, command) {
    const p = state.players[seat];
    if (command.type === 'move') {
        const { x } = command;
        if (!Number.isInteger(x) || x < 0 || x > 100) return false;
        const [lo, hi] = bounds(seat);
        const target = lo + (hi - lo) * x / 100;
        if (p.target === target) return false;
        p.target = target;
        return true;
    }
    if (command.type === 'jump') {
        if (p.h > 0 || p.vy > 0) return false;
        p.vy = JUMP_V;
        return true;
    }
    if (command.type === 'swing') {
        if (p.swingCool > 0 || state.sub === 'point') return false;
        p.swing = SWING_TIME;
        p.swingCool = SWING_COOL;
        return true;
    }
    return false;
}

const CODES = { move: 'm', jump: 'j', swing: 's' };

export function applyCommand(state, command, emit, seat = 0) {
    if (state.phase !== 'play' || !command || (seat !== 0 && seat !== 1) || isBot(state, seat)) return false;
    if (!act(state, seat, command)) return false;
    state.log.push(command.type === 'move' ? [state.frame, seat, 'm', command.x] : [state.frame, seat, CODES[command.type]]);
    return true;
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    for (const seat of [0, 1]) {
        if (isBot(state, seat)) cpuStep(state, seat, (command) => act(state, seat, command));
        movePlayer(state, seat);
    }
    if (state.sub === 'point') {
        // 落ちたボールは、そのまま砂の上
        if (--state.wait <= 0) {
            state.sub = 'serve';
            state.wait = 0;
            state.touches = { side: null, n: 0 };
            state.crosses = 0;
            state.hits = 0;
            state.rally = 0;
            state.lastHit = null;
            state.plan = null;
            holdBall(state);
        }
        return;
    }
    if (state.sub === 'serve') {
        holdBall(state);
        state.wait++;
        const p = state.players[state.server];
        if ((p.swing > 0 && state.wait > 20) || state.wait > SERVE_LIMIT) serve(state, emit);
        return;
    }
    state.rally++;
    const ball = state.ball;
    const before = sideOf(ball.x);
    if (moveBall(ball)) emit?.({ type: 'net' });
    for (const seat of [0, 1]) {
        const p = state.players[seat];
        if (p.touchCool > 0 || sideOf(ball.x) !== seat) continue;
        const dx = ball.x - p.x;
        const dy = ball.y - (GROUND - BODY - p.h);
        const reach = p.swing > 0 ? SWING_REACH : REACH;
        if (dx * dx + dy * dy >= reach * reach) continue;
        touch(state, seat, emit);
        break;
    }
    if (state.sub !== 'rally' || state.phase !== 'play') return;
    if (sideOf(ball.x) !== before) {
        state.crosses++;
        state.touches = { side: null, n: 0 };
        if (state.crosses >= MAX_CROSSES) {
            point(state, before, 'long', emit);
            return;
        }
    }
    if (ball.y >= GROUND - BALL_R) {
        ball.y = GROUND - BALL_R;
        const inside = ball.x >= LINE_LEFT - BALL_R && ball.x <= LINE_RIGHT + BALL_R;
        if (inside) point(state, 1 - sideOf(ball.x), 'floor', emit);
        else point(state, 1 - state.lastHit, 'out', emit);
    } else if (state.rally >= RALLY_LIMIT) {
        point(state, 1 - sideOf(ball.x), 'floor', emit);
    }
}

export const outcomeOf = (state) => ({ score: state.points[0], won: state.points[0] > state.points[1] });

/** 記録（[刻み, 席, 'm'|'j'|'s', x]）を、同じ刻みで入れ直す */
export function replay({ level, seed, two }, log, frames) {
    const state = createGame({ level, seed, two });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, seat, code, x] = log[at++];
            const command = code === 'm' ? { type: 'move', x } : { type: code === 'j' ? 'jump' : 'swing' };
            applyCommand(state, command, null, seat);
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (![saved.seed, saved.cpuRng, saved.frame, saved.wait, saved.server].every(Number.isFinite)) return null;
    if (!['serve', 'rally', 'point'].includes(saved.sub)) return null;
    if (![saved.points, saved.players, saved.log].every(Array.isArray) || !saved.ball || !saved.touches) return null;
    return JSON.parse(JSON.stringify(saved));
}
