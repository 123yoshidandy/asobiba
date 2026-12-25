/**
 * 線引き坂のルール（DOM に触れない）
 * 指で描いた線が地形になる。玉を落として、旗の輪に入れれば成功。線が短いほど星が多い
 * 物理は 60 分の 1 秒の固定の刻み（1刻みを 8 回に分ける）。足し算・掛け算・平方根だけで計算するので、同じ線なら必ず同じ結果になる
 * 操作（applyCommand）：{ type: 'stroke', points } / { type: 'undo' } / { type: 'clear' } / { type: 'drop' } / { type: 'stop' }
 */

import { LEVEL_DATA } from './levels.js';

export const FPS = 60;
export const W = 360;
export const H = 480;
export const BALL = 10;
export const GOAL = 18;
export const LINE_HALF = 3;
export const WALL_HALF = 4;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const START_CLEAR = BALL + 8;      // 玉の出る場所の近くには描けない
export const MAX_STROKES = 12;
export const MAX_POINTS = 120;
const MAX_HISTORY = 30;
const SUB = 8;
const GRAVITY = 600;
const BOUNCE = 0.25;
const ROLL = 0.9995;
const MAX_SPEED = 900;
export const MAX_TICKS = 20 * FPS;        // これ以上は転がさない
const STILL_TICKS = 2 * FPS;              // この間ほとんど動かなければ、止まったとみなす
const STILL_RANGE = 10;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const countOf = (level) => LEVEL_DATA[normalizeLevel(level)].length;
export const normalizeStage = (level, stage) => (Number.isInteger(stage) && stage >= 0 && stage < countOf(level) ? stage : 0);
export const stageData = (level, stage) => LEVEL_DATA[normalizeLevel(level)][normalizeStage(level, stage)];

// 点 (px,py) にいちばん近い線分の上の点
function closest(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = dx * dx + dy * dy;
    let k = len ? ((px - x1) * dx + (py - y1) * dy) / len : 0;
    k = k < 0 ? 0 : k > 1 ? 1 : k;
    return [x1 + dx * k, y1 + dy * k];
}

const near = (px, py, a, b) => {
    const [x, y] = closest(px, py, a[0], a[1], b[0], b[1]);
    return Math.sqrt((px - x) * (px - x) + (py - y) * (py - y));
};

export function lengthOf(strokes) {
    let total = 0;
    for (const s of strokes) {
        for (let i = 1; i < s.length; i++) {
            const dx = s[i][0] - s[i - 1][0];
            const dy = s[i][1] - s[i - 1][1];
            total += Math.sqrt(dx * dx + dy * dy);
        }
    }
    return Math.round(total);
}

export function starsFor(level, stage, length) {
    const { par3, par2 } = stageData(level, stage);
    return length <= par3 ? 3 : length <= par2 ? 2 : 1;
}

// 描いた線が使えるか。使えなければ理由
export function strokeProblem(level, stage, points) {
    const data = stageData(level, stage);
    if (!Array.isArray(points) || points.length < 2 || points.length > MAX_POINTS) return '線が短すぎるか、長すぎます';
    if (!points.every(p => Array.isArray(p) && Number.isInteger(p[0]) && Number.isInteger(p[1]) && p[0] >= 0 && p[0] <= W && p[1] >= 0 && p[1] <= H)) return '盤の中に描いてください';
    if (lengthOf([points]) < 10) return '線が短すぎます';
    for (let i = 1; i < points.length; i++) {
        if (near(data.ball[0], data.ball[1], points[i - 1], points[i]) < START_CLEAR) return '玉の近くには描けません';
        if (near(data.goal[0], data.goal[1], points[i - 1], points[i]) < GOAL) return '旗の輪の上には描けません';
    }
    return null;
}

export function createGame({ level = 'normal', stage = 0, seed = 1 } = {}) {
    const lv = normalizeLevel(level);
    const st = normalizeStage(lv, stage);
    const { ball } = stageData(lv, st);
    return {
        version: 1, level: lv, stage: st, seed, phase: 'draw', reason: null,
        strokes: [], history: [], tick: 0,
        ball: { x: ball[0], y: ball[1], vx: 0, vy: 0 },
        anchor: null, log: []
    };
}

function resetBall(state) {
    const { ball } = stageData(state.level, state.stage);
    state.ball = { x: ball[0], y: ball[1], vx: 0, vy: 0 };
    state.tick = 0;
    state.anchor = null;
    state.reason = null;
    state.phase = 'draw';
}

export function applyCommand(state, command) {
    const type = command?.type;
    if (state.phase === 'clear') return false;
    if (type === 'drop') {
        if (state.phase !== 'draw') return false;
        state.phase = 'run';
        state.anchor = { x: state.ball.x, y: state.ball.y, tick: 0 };
    } else if (type === 'stop') {
        if (state.phase !== 'run' && state.phase !== 'fail') return false;
        resetBall(state);
    } else if (type === 'stroke' || type === 'undo' || type === 'clear') {
        if (state.phase === 'run') return false;
        const before = state.strokes;
        if (type === 'stroke') {
            if (before.length >= MAX_STROKES || strokeProblem(state.level, state.stage, command.points)) return false;
            state.strokes = [...before, command.points.map(p => [p[0], p[1]])];
        } else if (type === 'undo') {
            if (!state.history.length) return false;
            state.strokes = state.history.pop();
        } else {
            if (!before.length) return false;
            state.strokes = [];
        }
        if (type !== 'undo') {
            state.history.push(before);
            if (state.history.length > MAX_HISTORY) state.history.shift();
        }
        if (state.phase === 'fail') resetBall(state);
    } else return false;
    state.log.push(type === 'stroke' ? { type, points: command.points.map(p => [p[0], p[1]]) } : { type });
    return true;
}

// 当たる線分の一覧 [x1, y1, x2, y2, 半分の太さ]
export function segmentsOf(state) {
    const list = stageData(state.level, state.stage).walls.map(w => [...w, WALL_HALF]);
    for (const s of state.strokes) {
        for (let i = 1; i < s.length; i++) list.push([s[i - 1][0], s[i - 1][1], s[i][0], s[i][1], LINE_HALF]);
    }
    return list;
}

function finish(state, phase, reason, emit) {
    state.phase = phase;
    state.reason = reason;
    emit({ type: phase, reason });
}

const NOOP = () => {};

export function step(state, emit = NOOP, segments = segmentsOf(state)) {
    if (state.phase !== 'run') return state;
    const { goal } = stageData(state.level, state.stage);
    const b = state.ball;
    const dt = 1 / (FPS * SUB);
    let hit = 0;
    state.tick++;
    for (let n = 0; n < SUB; n++) {
        b.vy += GRAVITY * dt;
        const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (speed > MAX_SPEED) { b.vx *= MAX_SPEED / speed; b.vy *= MAX_SPEED / speed; }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        for (const [x1, y1, x2, y2, half] of segments) {
            const [cx, cy] = closest(b.x, b.y, x1, y1, x2, y2);
            const dx = b.x - cx;
            const dy = b.y - cy;
            const d2 = dx * dx + dy * dy;
            const min = BALL + half;
            if (d2 >= min * min || d2 === 0) continue;
            const d = Math.sqrt(d2);
            const nx = dx / d;
            const ny = dy / d;
            b.x = cx + nx * min;
            b.y = cy + ny * min;
            const vn = b.vx * nx + b.vy * ny;
            if (vn >= 0) continue;
            // 小さな当たりは跳ねさせない（細かく震えて止まらないのを防ぐ）
            const e = vn < -60 ? BOUNCE : 0;
            b.vx -= (1 + e) * vn * nx;
            b.vy -= (1 + e) * vn * ny;
            b.vx *= ROLL;
            b.vy *= ROLL;
            hit = Math.max(hit, -vn);
        }
        if ((b.x - goal[0]) * (b.x - goal[0]) + (b.y - goal[1]) * (b.y - goal[1]) <= GOAL * GOAL) {
            finish(state, 'clear', 'goal', emit);
            return state;
        }
    }
    if (hit > 120) emit({ type: 'hit' });
    if (b.x < -BALL || b.x > W + BALL || b.y > H + BALL) finish(state, 'fail', 'out', emit);
    else if (state.tick - state.anchor.tick >= STILL_TICKS) {
        if ((b.x - state.anchor.x) * (b.x - state.anchor.x) + (b.y - state.anchor.y) * (b.y - state.anchor.y) < STILL_RANGE * STILL_RANGE) finish(state, 'fail', 'still', emit);
        else state.anchor = { x: b.x, y: b.y, tick: state.tick };
    }
    if (state.phase === 'run' && state.tick >= MAX_TICKS) finish(state, 'fail', 'time', emit);
    return state;
}

// 線を引いて落とし、終わるまで進める（テストと確かめ用）
export function simulate(level, stage, strokes) {
    const state = createGame({ level, stage });
    for (const points of strokes) if (!applyCommand(state, { type: 'stroke', points })) return null;
    applyCommand(state, { type: 'drop' });
    const segments = segmentsOf(state);
    while (state.phase === 'run') step(state, NOOP, segments);
    return state;
}

// 記録から作り直す。ran：落としたあとに進んだ刻みの数（途中の状態と比べるとき）
export function replay(start, log, ran = 0) {
    const state = createGame(start);
    for (let i = 0; i < log.length; i++) {
        applyCommand(state, log[i]);
        // 落としたあと次の操作があるときは、その前に終わりまで（途中で止めたときは、止めた操作で戻る）
        if (log[i].type === 'drop') {
            const limit = i === log.length - 1 ? ran : log[i + 1].type === 'stop' ? 0 : MAX_TICKS;
            const segments = segmentsOf(state);
            for (let t = 0; t < limit && state.phase === 'run'; t++) step(state, NOOP, segments);
        }
    }
    return state;
}

// 途中の保存を読み直す。壊れていれば null。落としている途中だった保存は、描くところへ戻す
export function restore(data) {
    if (data?.version !== 1 || data.phase === 'clear' || !LEVELS.includes(data.level)
        || normalizeStage(data.level, data.stage) !== data.stage || !Array.isArray(data.strokes) || !Array.isArray(data.log)) return null;
    if (!data.strokes.every(s => !strokeProblem(data.level, data.stage, s))) return null;
    const state = createGame(data);
    state.strokes = structuredClone(data.strokes);
    state.history = Array.isArray(data.history) ? structuredClone(data.history) : [];
    state.log = structuredClone(data.log);
    return state;
}

export const outcomeOf = (state) => ({
    won: state.phase === 'clear',
    score: state.phase === 'clear' ? starsFor(state.level, state.stage, lengthOf(state.strokes)) : 0
});
