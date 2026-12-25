/**
 * ピン落としのルール（DOM に触れない）
 * 上から玉を1発ずつ撃つ。当たったピンはその場で消える。印の付いた的をすべて消すと面クリア
 * 60 分の 1 秒の固定の刻み（さらに4つに分ける）で進める。面は難しさと面の番号から作る（seed は固定）
 * 消えたピンには二度と当たらず、壁はまっすぐなので、玉はいつか必ず下へ抜ける。念のための打ち切りもある
 * 操作（applyCommand）：{ type: 'shoot', aim }（aim は 0.5 度きざみの整数。0＝真下、正が右）
 */

import { sin, cos } from './det-math.js';
import { createRandom } from './random.js';

export const FPS = 60;
export const W = 360;
export const H = 480;
export const BALL = 7;
export const PEG = 9;
export const LAUNCH = { x: W / 2, y: 22 };
export const AIM_MAX = 170;
export const STAGES = 12;
export const MAX_FLIGHT = FPS * 20;
export const BONUS_HITS = 10;                 // 1発でこれだけ消すと、玉が1つ戻る
const SPEED = 400;
const GRAVITY = 620;
const BOUNCE = 0.78;
const WALL = 0.82;
const SUB = 4;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };

// 玉の数・的の数・道すじの見せ方
export const RULES = {
    easy: { balls: 8, targets: (stage) => 8 + Math.floor(stage / 2), bounce: 26, length: 900 },
    normal: { balls: 6, targets: (stage) => 10 + Math.floor(stage * 2 / 3), bounce: 0, length: 900 },
    strong: { balls: 5, targets: (stage) => 12 + stage, bounce: 0, length: 120 }
};

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeStage = (stage) => (Number.isInteger(stage) && stage >= 1 && stage <= STAGES ? stage : 1);

// 並べ方（左半分を決めて、左右対称にする）。戻り値：ピンを置ける場所
const SHAPES = [
    // 互い違いの段
    () => Array.from({ length: 8 }, (_, row) => Array.from({ length: row % 2 ? 4 : 5 }, (_, i) => [(row % 2 ? 46 : 28) + i * 36, 110 + row * 42])).flat(),
    // 山と谷
    () => Array.from({ length: 6 }, (_, row) => Array.from({ length: 5 }, (_, i) => [26 + i * 36, 110 + row * 52 + (i % 3) * 18])).flat(),
    // 斜めの列
    () => Array.from({ length: 7 }, (_, row) => Array.from({ length: 5 }, (_, i) => [24 + i * 34 + (row % 3) * 10, 104 + row * 46 + i * 9])).flat()
];

export function makeBoard(level, stage) {
    const id = normalizeLevel(level);
    const number = normalizeStage(stage);
    const random = createRandom((Math.imul(LEVELS.indexOf(id) + 1, 7919) + Math.imul(number, 104729)) >>> 0);
    const shape = SHAPES[(number - 1) % SHAPES.length]();
    const half = shape.filter(([x]) => x <= W / 2 - PEG - 2).filter(() => random() < 0.8);
    const pegs = half.flatMap(([x, y]) => {
        const dy = Math.floor(random() * 9) - 4;
        return [{ x, y: y + dy, target: false }, { x: W - x, y: y + dy, target: false }];
    });
    let left = Math.min(pegs.length, RULES[id].targets(number));
    while (left > 0) {
        const peg = pegs[Math.floor(random() * pegs.length)];
        if (peg.target) continue;
        peg.target = true;
        left--;
    }
    return pegs;
}

export function createGame(stage = 1, level = 'normal') {
    const id = normalizeLevel(level);
    const number = normalizeStage(stage);
    return {
        version: 1, level: id, stage: number, phase: 'play', frame: 0, score: 0,
        balls: RULES[id].balls, used: 0, aim: 0, ball: null, flight: 0, hits: 0,
        pegs: makeBoard(id, number), log: []
    };
}

export const targetsLeft = (state) => state.pegs.filter(p => p.target).length;
export const canShoot = (state) => state.phase === 'play' && !state.ball && state.balls > 0;

export const clampAim = (aim) => Math.max(-AIM_MAX, Math.min(AIM_MAX, Math.round(aim) || 0));

// 端末によって三角関数の最後の桁が違っても同じ道になるように、丸めて使う
export function launchVelocity(aim) {
    const rad = aim * Math.PI / 360;
    const round = (v) => Math.round(v * 1e6) / 1e6;
    return { vx: round(sin(rad)) * SPEED, vy: round(cos(rad)) * SPEED };
}

export function applyCommand(state, command) {
    if (command?.type !== 'shoot' || !canShoot(state) || !Number.isInteger(command.aim) || Math.abs(command.aim) > AIM_MAX) return false;
    state.aim = command.aim;
    state.balls--;
    state.used++;
    state.flight = 0;
    state.hits = 0;
    state.ball = { x: LAUNCH.x, y: LAUNCH.y, ...launchVelocity(command.aim) };
    state.log.push([state.frame, command.aim]);
    return true;
}

// 玉を、刻みの4分の1だけ進める。戻り値：当たったもの（'wall' か ピンの番号）。なければ null
function advance(ball, pegs) {
    const dt = 1 / (FPS * SUB);
    let hit = null;
    ball.vy += GRAVITY * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    if (ball.x < BALL) { ball.x = BALL; ball.vx = Math.abs(ball.vx) * WALL; hit = 'wall'; }
    if (ball.x > W - BALL) { ball.x = W - BALL; ball.vx = -Math.abs(ball.vx) * WALL; hit = 'wall'; }
    if (ball.y < BALL && ball.vy < 0) { ball.y = BALL; ball.vy = -ball.vy * WALL; hit = 'wall'; }
    const reach = BALL + PEG;
    for (let i = 0; i < pegs.length; i++) {
        const dx = ball.x - pegs[i].x;
        const dy = ball.y - pegs[i].y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= reach * reach) continue;
        const d = Math.sqrt(d2);
        const nx = d ? dx / d : 0;
        const ny = d ? dy / d : -1;
        ball.x = pegs[i].x + nx * reach;
        ball.y = pegs[i].y + ny * reach;
        const into = ball.vx * nx + ball.vy * ny;
        if (into < 0) {
            ball.vx -= (1 + BOUNCE) * into * nx;
            ball.vy -= (1 + BOUNCE) * into * ny;
        }
        return i;
    }
    return hit;
}

function finishShot(state, emit) {
    state.ball = null;
    if (state.hits >= BONUS_HITS) {
        state.balls++;
        emit?.({ type: 'extra', hits: state.hits });
    }
    if (!state.balls) {
        state.phase = 'over';
        emit?.({ type: 'over' });
    }
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (!state.ball) return;
    state.flight++;
    for (let s = 0; s < SUB; s++) {
        const hit = advance(state.ball, state.pegs);
        if (hit === 'wall') emit?.({ type: 'bounce' });
        else if (hit !== null) {
            const [peg] = state.pegs.splice(hit, 1);
            state.hits++;
            // 1発で続けて当てるほど、高い点
            state.score += (peg.target ? 100 : 10) * (1 + Math.floor(state.hits / 4));
            emit?.({ type: peg.target ? 'target' : 'peg', x: peg.x, y: peg.y, hits: state.hits });
            if (peg.target && !targetsLeft(state)) {
                state.score += state.balls * 500;
                state.ball = null;
                state.phase = 'clear';
                emit?.({ type: 'clear' });
                return;
            }
        }
        if (state.ball.y > H + BALL) break;
    }
    if (state.ball.y > H + BALL || state.flight >= MAX_FLIGHT) finishShot(state, emit);
}

export function runShot(state, emit) {
    while (state.ball && state.phase === 'play') step(state, emit);
}

// 狙いの道すじ（はじめの軌道だけ）：最初に何かへ当たるまで。やさしいは、跳ね返った先も少しだけ
export function guidePoints(state, aim) {
    const { bounce, length } = RULES[state.level];
    const ball = { x: LAUNCH.x, y: LAUNCH.y, ...launchVelocity(clampAim(aim)) };
    const points = [];
    let travelled = 0;
    let last = 0;
    let after = -1;
    for (let i = 0; i < FPS * SUB * 3; i++) {
        const x = ball.x;
        const y = ball.y;
        const hit = advance(ball, state.pegs);
        const d = Math.sqrt((ball.x - x) * (ball.x - x) + (ball.y - y) * (ball.y - y));
        travelled += d;
        last += d;
        if (last >= 14) {
            points.push({ x: ball.x, y: ball.y });
            last = 0;
        }
        if (hit !== null && after < 0) {
            if (!bounce) break;
            after = bounce * SUB;
        }
        if (travelled >= length || ball.y > H || after-- === 0) break;
    }
    return points;
}

export function replay(stage, level, log, frames) {
    const state = createGame(stage, level);
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) applyCommand(state, { type: 'shoot', aim: log[at++][1] });
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

const finite = (list) => list.every(Number.isFinite);

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || normalizeStage(saved.stage) !== saved.stage) return null;
    if (!Array.isArray(saved.pegs) || !saved.pegs.every(p => finite([p?.x, p?.y])) || !Array.isArray(saved.log)) return null;
    if (saved.ball && !finite([saved.ball.x, saved.ball.y, saved.ball.vx, saved.ball.vy])) return null;
    if (!finite([saved.frame, saved.score, saved.balls, saved.used, saved.aim, saved.flight, saved.hits])) return null;
    return JSON.parse(JSON.stringify(saved));
}
