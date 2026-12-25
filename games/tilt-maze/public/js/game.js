/**
 * 玉ころがしのルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。乱数は使わないので、傾きの記録だけで同じ動きになる
 * 盤の座標は、マス1つが 1。操作（applyCommand）：{ type: 'tilt', x, y }（-8〜8 の整数。指で引いた向きと強さ）
 */

import { COURSES } from './courses.js';

export const FPS = 60;
export const WIDTH = 9;
export const HEIGHT = 11;
export const STAGES = 5;
export const BALL = 0.3;
export const HOLE_REACH = 0.36;
export const GOAL_REACH = 0.4;
export const TILT_MAX = 8;
export const FALL_FRAMES = 48;
export const CLEAR_FRAMES = 60;
const ACCEL = 13;
const DRAG = 0.972;
const MAX_SPEED = 5.5;
const BOUNCE = 0.3;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');

export const boardOf = (level, stage) => COURSES[level][stage];
export const tileAt = (board, x, y) => (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT ? '#' : board[y][x]);

export function startOf(board) {
    const y = board.findIndex(row => row.includes('S'));
    return { x: board[y].indexOf('S') + 0.5, y: y + 0.5 };
}

const ballAt = ({ x, y }) => ({ x, y, vx: 0, vy: 0 });

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const id = normalizeLevel(level);
    const start = startOf(boardOf(id, 0));
    return {
        version: 1, level: id, seed: seed >>> 0, phase: 'play', frame: 0, stage: 0, stageStart: 0,
        ball: ballAt(start), tx: 0, ty: 0, flag: start, wait: 0, waiting: null,
        falls: 0, stageFalls: 0, score: 0, log: []
    };
}

const clampTilt = (v) => Math.max(-TILT_MAX, Math.min(TILT_MAX, v));

export function applyCommand(state, command) {
    if (command?.type !== 'tilt' || state.phase !== 'play' || !Number.isInteger(command.x) || !Number.isInteger(command.y)) return false;
    const x = clampTilt(command.x);
    const y = clampTilt(command.y);
    if (x === state.tx && y === state.ty) return false;
    state.tx = x;
    state.ty = y;
    state.log.push([state.frame, x, y]);
    return true;
}

// 壁にめり込んだ分を押し戻し、向かっていた速さを弱めて返す
function collide(board, ball, emit) {
    for (let y = Math.floor(ball.y - BALL); y <= Math.floor(ball.y + BALL); y++) {
        for (let x = Math.floor(ball.x - BALL); x <= Math.floor(ball.x + BALL); x++) {
            if (tileAt(board, x, y) !== '#') continue;
            const dx = ball.x - Math.max(x, Math.min(x + 1, ball.x));
            const dy = ball.y - Math.max(y, Math.min(y + 1, ball.y));
            const distance = Math.sqrt(dx * dx + dy * dy);
            if (distance >= BALL || distance === 0) continue;
            const nx = dx / distance;
            const ny = dy / distance;
            ball.x += nx * (BALL - distance);
            ball.y += ny * (BALL - distance);
            const into = ball.vx * nx + ball.vy * ny;
            if (into >= 0) continue;
            ball.vx -= (1 + BOUNCE) * into * nx;
            ball.vy -= (1 + BOUNCE) * into * ny;
            if (into < -2) emit?.({ type: 'bump' });
        }
    }
}

// 端末とサーバーで同じ結果になるように、距離は掛け算と平方根だけで求める
const near = (ball, x, y, reach) => {
    const dx = ball.x - x - 0.5;
    const dy = ball.y - y - 0.5;
    return Math.sqrt(dx * dx + dy * dy) < reach;
};

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (state.wait > 0) {
        if (--state.wait === 0) after(state, emit);
        return;
    }
    const board = boardOf(state.level, state.stage);
    const ball = state.ball;
    ball.vx = (ball.vx + state.tx / TILT_MAX * ACCEL / FPS) * DRAG;
    ball.vy = (ball.vy + state.ty / TILT_MAX * ACCEL / FPS) * DRAG;
    const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
    if (speed > MAX_SPEED) {
        ball.vx *= MAX_SPEED / speed;
        ball.vy *= MAX_SPEED / speed;
    }
    if (!state.tx && !state.ty && speed < 0.05) {
        ball.vx = 0;
        ball.vy = 0;
    }
    ball.x += ball.vx / FPS;
    ball.y += ball.vy / FPS;
    collide(board, ball, emit);
    const cx = Math.floor(ball.x);
    const cy = Math.floor(ball.y);
    const tile = tileAt(board, cx, cy);
    if (tile === 'o' && near(ball, cx, cy, HOLE_REACH)) {
        state.falls++;
        state.stageFalls++;
        state.wait = FALL_FRAMES;
        state.waiting = 'fall';
        emit?.({ type: 'fall' });
    } else if (tile === 'F' && (state.flag.x !== cx + 0.5 || state.flag.y !== cy + 0.5)) {
        state.flag = { x: cx + 0.5, y: cy + 0.5 };
        emit?.({ type: 'flag' });
    } else if (tile === 'G' && near(ball, cx, cy, GOAL_REACH)) {
        const seconds = Math.floor((state.frame - state.stageStart) / FPS);
        state.score += Math.max(100, 1000 - seconds * 5 - state.stageFalls * 50);
        state.wait = CLEAR_FRAMES;
        state.waiting = 'clear';
        emit?.({ type: 'clear', stage: state.stage });
    }
}

// 落ちたあと・ゴールしたあとの続き
function after(state, emit) {
    const what = state.waiting;
    state.waiting = null;
    state.tx = 0;
    state.ty = 0;
    if (what === 'fall') {
        state.ball = ballAt(state.flag);
        return;
    }
    if (state.stage + 1 >= STAGES) {
        state.phase = 'over';
        emit?.({ type: 'over' });
        return;
    }
    state.stage++;
    state.stageStart = state.frame;
    state.stageFalls = 0;
    state.flag = startOf(boardOf(state.level, state.stage));
    state.ball = ballAt(state.flag);
}

export const outcomeOf = (state) => ({ score: state.score, won: state.phase === 'over' });

export function replay({ level, seed }, log, frames) {
    const state = createGame({ level, seed });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, x, y] = log[at++];
            applyCommand(state, { type: 'tilt', x, y });
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (!Number.isInteger(saved.stage) || saved.stage < 0 || saved.stage >= STAGES || !Array.isArray(saved.log)) return null;
    if (![saved.ball?.x, saved.ball?.y, saved.ball?.vx, saved.ball?.vy, saved.flag?.x, saved.flag?.y, saved.frame, saved.score, saved.wait, saved.falls, saved.tx, saved.ty].every(Number.isFinite)) return null;
    return JSON.parse(JSON.stringify(saved));
}
