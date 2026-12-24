/**
 * ばねだまのルール（DOM に触れない）
 *
 * 60 分の 1 秒の固定の刻みで進める。計算は四則と平方根だけなので、端末が違っても同じ結果になる
 * 操作（applyCommand）：{ type: 'shoot', dx, dy }（指で引いた分。右下へ引くと左上へ飛ぶ。整数で、長さは 100 まで）
 */

import { LEVELS_DATA } from './levels.js';

export const FPS = 60;
export const W = 360;
export const H = 460;
export const CELL = 24;
export const GROUND = 432;
export const COLS = 15;
export const LEFT_COLS = 7;                 // 面のデータは、ここから右の列
export const ORIGIN = { x: 62, y: 340 };    // 玉を放つところ
export const BALL_R = 9;
export const TARGET_R = 10;
export const PULL_MAX = 100;
export const PULL_MIN = 15;
export const POWER = 11.5;                  // いっぱいに引いたときの速さ（1刻みの px）
export const GRAVITY = 0.22;
export const STAGES = LEVELS_DATA.length;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// extra：玉の数の上乗せ / guide：道すじを見せる刻みの数
export const RULES = {
    easy: { extra: 4, guide: 70 },
    normal: { extra: 2, guide: 32 },
    strong: { extra: 0, guide: 14 }
};
export const BALL_BONUS = 1000;    // 面をクリアしたときの、残った玉1つの点
const SUB = 4;
const KINDS = { t: 'target', w: 'wood', s: 'stone', b: 'bomb', x: 'iron' };
const HP = { target: 1, wood: 1, stone: 2, bomb: 1, iron: 1 };
const SCORE = { target: 500, wood: 50, stone: 100, bomb: 50 };

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeStage = (stage) => (Number.isInteger(stage) && stage >= 1 && stage <= STAGES ? stage : 1);

export function buildBlocks(stage) {
    const { rows } = LEVELS_DATA[stage - 1];
    const blocks = [];
    rows.forEach((row, r) => [...row].forEach((ch, c) => {
        const kind = KINDS[ch];
        if (!kind) return;
        blocks.push({ id: blocks.length + 1, kind, col: c + LEFT_COLS, y: GROUND - (rows.length - r) * CELL, vy: 0, fall: 0, hp: HP[kind] });
    }));
    return blocks;
}

export function createGame(stage = 1, level = 'normal') {
    const lv = normalizeLevel(level);
    const number = normalizeStage(stage);
    return {
        version: 1, stage: number, level: lv, phase: 'play', frame: 0, score: 0,
        balls: LEVELS_DATA[number - 1].par + RULES[lv].extra, used: 0,
        blocks: buildBlocks(number), ball: null, moving: false, log: []
    };
}

export const targetsLeft = (state) => state.blocks.reduce((n, b) => n + (b.kind === 'target' ? 1 : 0), 0);

// 引いた分を、放つ速さにする。短すぎるときは null
export function launchVelocity(dx, dy) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length < PULL_MIN) return null;
    const power = Math.min(length, PULL_MAX) / PULL_MAX * POWER;
    return { vx: -dx / length * power, vy: -dy / length * power };
}

// 盤が止まっていて、次の玉を放てる
export const canShoot = (state) => state.phase === 'play' && !state.ball && !state.moving && state.balls > 0;

export function applyCommand(state, command) {
    if (command?.type !== 'shoot' || !canShoot(state)) return false;
    const { dx, dy } = command;
    if (!Number.isInteger(dx) || !Number.isInteger(dy)) return false;
    const v = launchVelocity(dx, dy);
    if (!v) return false;
    state.balls--;
    state.used++;
    state.ball = { x: ORIGIN.x, y: ORIGIN.y, vx: v.vx, vy: v.vy, age: 0, slow: 0 };
    state.log.push({ type: 'shoot', dx, dy, frame: state.frame });
    return true;
}

function remove(state, block, emit) {
    const at = state.blocks.indexOf(block);
    if (at < 0) return;
    state.blocks.splice(at, 1);
    state.score += SCORE[block.kind];
    const x = block.col * CELL + CELL / 2;
    const y = block.y + CELL / 2;
    emit?.({ type: block.kind === 'target' ? 'target' : 'break', kind: block.kind, x, y });
    if (block.kind !== 'bomb') return;
    emit?.({ type: 'blast', x, y });
    const near = state.blocks.filter(b => b.kind !== 'iron' && Math.abs(b.col - block.col) <= 1 && Math.abs(b.y - block.y) <= CELL * 1.5);
    for (const b of near) remove(state, b, emit);
}

// 玉と、いちばん深く重なっているマス（的は円）
function contact(state, ball) {
    let best = null;
    for (const block of state.blocks) {
        const left = block.col * CELL;
        let nx, ny, depth;
        if (block.kind === 'target') {
            const dx = ball.x - (left + CELL / 2);
            const dy = ball.y - (block.y + CELL / 2);
            const d = Math.sqrt(dx * dx + dy * dy);
            depth = BALL_R + TARGET_R - d;
            if (depth <= 0) continue;
            nx = d ? dx / d : 0;
            ny = d ? dy / d : -1;
        } else {
            const cx = Math.max(left, Math.min(left + CELL, ball.x));
            const cy = Math.max(block.y, Math.min(block.y + CELL, ball.y));
            const dx = ball.x - cx;
            const dy = ball.y - cy;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d >= BALL_R) continue;
            if (d > 0) {
                nx = dx / d;
                ny = dy / d;
                depth = BALL_R - d;
            } else {
                // 中心がマスの中に入ったときは、来た向きへ戻す
                const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy) || 1;
                nx = -ball.vx / speed;
                ny = -ball.vy / speed;
                depth = BALL_R;
            }
        }
        if (!best || depth > best.depth) best = { block, nx, ny, depth };
    }
    return best;
}

function hit(state, ball, c, emit) {
    const { block, nx, ny, depth } = c;
    const into = -(ball.vx * nx + ball.vy * ny);
    if (block.kind === 'target') {
        remove(state, block, emit);
        ball.vx *= 0.9;
        ball.vy *= 0.9;
        return;
    }
    if ((block.kind === 'wood' && into > 1) || (block.kind === 'bomb' && into > 0.5)) {
        remove(state, block, emit);
        ball.vx *= 0.62;
        ball.vy *= 0.62;
        return;
    }
    ball.x += nx * depth;
    ball.y += ny * depth;
    if (into <= 0) return;
    if (block.kind === 'stone' && into >= 3) {
        block.hp--;
        if (block.hp <= 0) remove(state, block, emit);
        else emit?.({ type: 'crack', x: ball.x, y: ball.y });
    } else if (into > 1.5) emit?.({ type: 'bounce', x: ball.x, y: ball.y });
    ball.vx += nx * into * 1.5;
    ball.vy += ny * into * 1.5;
    ball.vx *= 0.94;
    ball.vy *= 0.94;
}

function moveBall(state, emit) {
    const ball = state.ball;
    ball.age++;
    ball.vy += GRAVITY;
    for (let i = 0; i < SUB; i++) {
        ball.x += ball.vx / SUB;
        ball.y += ball.vy / SUB;
        if (ball.y > GROUND - BALL_R) {
            ball.y = GROUND - BALL_R;
            if (ball.vy > 0) ball.vy = ball.vy > 1.2 ? -ball.vy * 0.4 : 0;
            ball.vx *= 0.985;
        }
        const c = contact(state, ball);
        if (c) hit(state, ball, c, emit);
    }
    const speed = ball.vx * ball.vx + ball.vy * ball.vy;
    ball.slow = speed < 0.6 ? ball.slow + 1 : 0;
    if (ball.x > W + 20 || ball.x < -20 || ball.slow > 20 || ball.age > 420) state.ball = null;
}

// 支えのないマスを、下から順に落とす。戻り値：まだ落ちているものがある
function settle(state, emit) {
    let moving = false;
    const order = [...state.blocks].sort((a, b) => b.y - a.y || a.col - b.col);
    for (const block of order) {
        if (block.kind === 'iron' || !state.blocks.includes(block)) continue;
        let below = null;
        for (const other of state.blocks) {
            if (other !== block && other.col === block.col && other.y > block.y && (!below || other.y < below.y)) below = other;
        }
        const floor = (below ? below.y : GROUND) - CELL;
        if (block.y >= floor && !block.vy) continue;
        block.vy = Math.min(8, block.vy + 0.35);
        const dy = Math.min(block.vy, floor - block.y);
        block.y += dy;
        block.fall += dy;
        if (block.y < floor) {
            moving = true;
            continue;
        }
        if (below?.vy) {          // 下もまだ落ちている：同じ速さで続ける
            block.vy = below.vy;
            moving = true;
            continue;
        }
        const fall = block.fall;
        block.vy = 0;
        block.fall = 0;
        if (fall < CELL / 2) continue;
        emit?.({ type: 'land', x: block.col * CELL + CELL / 2, y: block.y + CELL });
        // 落ちてきたものに当たった的は倒れる。高いところから落ちた的も倒れる
        if (below?.kind === 'target') { remove(state, below, emit); moving = true; }
        if (block.kind === 'bomb') { remove(state, block, emit); moving = true; }
        else if (block.kind === 'target' && fall >= CELL * 1.5) { remove(state, block, emit); moving = true; }
    }
    return moving;
}

// 1刻み進める
export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (state.ball) moveBall(state, emit);
    state.moving = settle(state, emit);
    if (state.ball || state.moving) return;
    if (!targetsLeft(state)) {
        state.phase = 'clear';
        state.score += state.balls * BALL_BONUS;
        emit?.({ type: 'clear' });
    } else if (state.balls <= 0) {
        state.phase = 'over';
        emit?.({ type: 'over' });
    }
}

// 盤が止まるまで進める（確かめ用と、道すじを試すとき）
export function runShot(state, emit) {
    for (let i = 0; i < 1500 && state.phase === 'play' && (state.ball || state.moving); i++) step(state, emit);
    return state;
}

// 記録した操作を、同じ刻みで入れ直す
export function replay(stage, level, log, frames) {
    const state = createGame(stage, level);
    let at = 0;
    while (state.frame <= frames) {
        while (at < log.length && log[at].frame === state.frame) applyCommand(state, log[at++]);
        if (state.frame === frames || state.phase !== 'play') break;
        step(state);
    }
    return state;
}

// 放つ前の道すじ（重力だけ。ものに当たるところまでは見せない）
export function guidePoints(state, dx, dy) {
    const v = launchVelocity(dx, dy);
    if (!v) return [];
    const points = [];
    let { x, y } = ORIGIN;
    let { vx, vy } = v;
    for (let i = 1; i <= RULES[state.level].guide; i++) {
        vy += GRAVITY;
        x += vx;
        y += vy;
        if (x > W || x < 0 || y > GROUND - BALL_R) break;
        if (i % 4 === 0) points.push({ x, y });
    }
    return points;
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play') return null;
    if (!LEVELS.includes(saved.level) || normalizeStage(saved.stage) !== saved.stage) return null;
    if (!Array.isArray(saved.blocks) || !Array.isArray(saved.log) || !Number.isFinite(saved.balls)) return null;
    return JSON.parse(JSON.stringify(saved));
}
