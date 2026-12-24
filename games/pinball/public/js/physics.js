/**
 * 台の物理（DOM に触れない。乱数は渡されたものだけを使う）
 *
 * 固定の時間刻み（DT = 1/120 秒）を、さらに SUBSTEPS に分けて進める。描画の速さには依存しない。
 * ボールの速さの上限（MAX_SPEED）で、1回の細かい刻みの移動が、ボールの半径より十分に小さくなる
 * （通り抜け＝トンネリングを防ぐ）。壁・フリッパーとの当たりは「円と線分」で、めり込んだ分を押し戻す。
 *
 *   重力（GRAVITY）・反発（restitution）・摩擦（FRICTION）は簡単な式にしている
 *   フリッパーは、動いているときの面の速さをボールとの相対速度に入れる（打ち返す強さになる）
 */

import { cos, hypot, sin } from './exact-math.js';
import { BALL_R, BALL_START, DRAIN_Y, FLIPPERS, SLINGS, TABLES, normalizeTable } from './table.js';

export const DT = 1 / 120;
export const SUBSTEPS = 4;
export const GRAVITY = 760;           // 下向きの加速（点/秒²）
export const MAX_SPEED = 1500;        // ボールの速さの上限（点/秒）。1 刻みで 3.1 点しか動かない
export const FLIPPER_UP_SPEED = 20;   // フリッパーを上げる速さ（ラジアン/秒）
export const FLIPPER_DOWN_SPEED = 14; // 下げる速さ
export const STUCK_SECONDS = 2.5;     // 何も押さずに止まっている時間が、これを超えたら台が軽く弾く

const FLIPPER_R = 5;
const TARGET_R = 3.5;
const FRICTION = 0.03;     // 当たったときに、面に沿った速さが減る割合
const DRAG = 0.04;         // 空気の抵抗（1 秒あたりに減る割合）
const RESTING = 22;        // これより遅い当たりは、跳ね返さない（転がる）
const WALL_E = 0.45;       // 反発係数（跳ね返る速さ ÷ 当たる速さ）
const FLIPPER_E = 0.35;
const BUMPER_E = 0.8;
const BUMPER_KICK = 380;   // バンパーが弾く最低の速さ
const SLING_E = 0.5;
const SLING_KICK = 520;
const TARGET_E = 0.4;

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

export function createWorld(tableId) {
    const def = TABLES[normalizeTable(tableId)];
    return {
        def,            // 台（TABLES の1つ）
        ball: { x: BALL_START.x, y: BALL_START.y, vx: 0, vy: 0, held: true },
        flippers: FLIPPERS.map(f => ({ angle: f.rest, omega: 0 })),
        targetsDown: def.targets.map(() => false),
        still: 0,       // 何も押さずに、ほとんど動かない時間（秒）
        kicks: true,    // false なら、バンパー・スリングショットが弾く力を足さない（エネルギーの確かめ用）
        events: []      // この 1 刻みで起きたこと：{ type: 'bumper'|'sling'|'target'|'flipper'|'rescue', i, speed }
    };
}

// フリッパーの線分（軸→先）
export function flipperSegment(def, angle) {
    return [def.px, def.py, def.px + def.len * cos(angle), def.py + def.len * sin(angle)];
}

// 円（ボール）と、太さ pad の線分の当たり。当たっていなければ null
function contact(ball, ax, ay, bx, by, pad) {
    const abx = bx - ax;
    const aby = by - ay;
    const len2 = abx * abx + aby * aby;
    const t = len2 ? clamp(((ball.x - ax) * abx + (ball.y - ay) * aby) / len2, 0, 1) : 0;
    const cx = ax + abx * t;
    const cy = ay + aby * t;
    let dx = ball.x - cx;
    let dy = ball.y - cy;
    const reach = BALL_R + pad;
    const d2 = dx * dx + dy * dy;
    if (d2 >= reach * reach) return null;
    let d = Math.sqrt(d2);
    if (d < 1e-9) {
        const len = Math.sqrt(len2) || 1;
        dx = -aby / len;
        dy = abx / len;
        d = 0;
    } else {
        dx /= d;
        dy /= d;
    }
    return { nx: dx, ny: dy, pen: reach - d, cx, cy };
}

/**
 * 当たりの処理。めり込みを押し戻し、法線方向の相対速度を反発係数で返す
 * surface：面の速さ { x, y }（動くフリッパー）。kick：弾く最低の速さ（0 なら普通の反発）
 * 返り値：当たる前の、面に向かう速さ（当たらなかったら 0）
 */
function bounce(ball, hit, e, surface, kick) {
    ball.x += hit.nx * hit.pen;
    ball.y += hit.ny * hit.pen;
    const rvx = ball.vx - surface.x;
    const rvy = ball.vy - surface.y;
    const vn = rvx * hit.nx + rvy * hit.ny;
    if (vn >= 0) return 0;
    const impact = -vn;
    let away = impact < RESTING && !kick ? 0 : e * impact;
    if (kick && impact > 40 && away < kick) away = kick;
    // 面に沿った速さは、はっきり当たったときだけ減らす（転がっているときに毎回減らすと、斜面で止まってしまう）
    const grip = impact < RESTING ? 1 : 1 - FRICTION;
    const tx = rvx - vn * hit.nx;
    const ty = rvy - vn * hit.ny;
    ball.vx = surface.x + tx * grip + away * hit.nx;
    ball.vy = surface.y + ty * grip + away * hit.ny;
    return impact;
}

const NO_SURFACE = { x: 0, y: 0 };

function collideAll(world) {
    const { ball } = world;
    const events = world.events;

    for (const wall of world.def.walls) {
        const hit = contact(ball, wall.a[0], wall.a[1], wall.b[0], wall.b[1], 0);
        if (!hit) continue;
        // 一方通行の板は、ボールの中心が「ぶつかる側」にあるときだけ当たる
        if (wall.side && hit.nx * wall.side[0] + hit.ny * wall.side[1] < 0.1) continue;
        bounce(ball, hit, WALL_E, NO_SURFACE, 0);
    }

    FLIPPERS.forEach((def, i) => {
        const f = world.flippers[i];
        const [ax, ay, bx, by] = flipperSegment(def, f.angle);
        const hit = contact(ball, ax, ay, bx, by, FLIPPER_R);
        if (!hit) return;
        // 当たった点の、フリッパーの面の速さ（軸から見た位置を、角速度で回した速さ）
        const rx = hit.cx - def.px;
        const ry = hit.cy - def.py;
        const surface = { x: -f.omega * ry, y: f.omega * rx };
        const impact = bounce(ball, hit, FLIPPER_E, surface, 0);
        if (impact > 120) events.push({ type: 'flipper', i, speed: impact });
    });

    world.def.bumpers.forEach((bumper, i) => {
        const dx = ball.x - bumper.x;
        const dy = ball.y - bumper.y;
        const reach = BALL_R + bumper.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= reach * reach) return;
        const d = Math.sqrt(d2) || 1e-9;
        const hit = { nx: dx / d, ny: dy / d, pen: reach - d };
        const impact = bounce(ball, hit, BUMPER_E, NO_SURFACE, world.kicks ? BUMPER_KICK : 0);
        if (impact > 40) events.push({ type: 'bumper', i, speed: impact });
    });

    SLINGS.forEach((sling, i) => {
        const pts = sling.points;
        pts.forEach((p, k) => {
            const q = pts[(k + 1) % pts.length];
            const hit = contact(ball, p[0], p[1], q[0], q[1], 0);
            if (!hit) return;
            const kicker = k === sling.kickEdge;
            const impact = bounce(ball, hit, kicker ? SLING_E : WALL_E, NO_SURFACE, kicker && world.kicks ? SLING_KICK : 0);
            if (kicker && impact > 40) events.push({ type: 'sling', i, speed: impact });
        });
    });

    world.def.targets.forEach((target, i) => {
        if (world.targetsDown[i]) return;
        const hit = contact(ball, target.a[0], target.a[1], target.b[0], target.b[1], TARGET_R);
        if (!hit) return;
        const impact = bounce(ball, hit, TARGET_E, NO_SURFACE, 0);
        if (impact > 30) {
            world.targetsDown[i] = true;
            events.push({ type: 'target', i, speed: impact });
        }
    });
}

function substep(world, controls, dt) {
    for (const [i, def] of FLIPPERS.entries()) {
        const f = world.flippers[i];
        const pressed = def.side === 'left' ? controls.left : controls.right;
        const goal = pressed ? def.up : def.rest;
        const speed = pressed ? FLIPPER_UP_SPEED : FLIPPER_DOWN_SPEED;
        const move = clamp(goal - f.angle, -speed * dt, speed * dt);
        f.angle += move;
        f.omega = move / dt;
    }

    const { ball } = world;
    if (ball.held) return;

    ball.vy += GRAVITY * dt;
    const drag = 1 - DRAG * dt;
    ball.vx *= drag;
    ball.vy *= drag;
    const speed = hypot(ball.vx, ball.vy);
    if (speed > MAX_SPEED) {
        ball.vx *= MAX_SPEED / speed;
        ball.vy *= MAX_SPEED / speed;
    }
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    // 角で2つの面に挟まれても収まるように、2回まわす
    collideAll(world);
    collideAll(world);
}

/**
 * 1 刻み（DT 秒）進める。controls：{ left, right }（フリッパーを押しているか）
 * rand：台が止まったボールを弾くときの乱数（シード付き）。返り値：ボールが落ちたか
 */
export function step(world, controls, rand) {
    world.events = [];
    for (let i = 0; i < SUBSTEPS; i++) substep(world, controls, DT / SUBSTEPS);

    const { ball } = world;
    if (ball.held) return false;

    // 何も押さないまま、板の上でほとんど動かないときは、台が軽く弾く（ターゲットの上などで止まる）
    const idle = !controls.left && !controls.right;
    const slow = hypot(ball.vx, ball.vy) < 20 && ball.x < 358 && ball.y < 700;
    world.still = idle && slow ? world.still + DT : 0;
    if (world.still > STUCK_SECONDS) {
        world.still = 0;
        ball.vx += (rand() - 0.5) * 500;
        ball.vy -= 260 + rand() * 120;
        world.events.push({ type: 'rescue', i: 0, speed: 0 });
    }
    return ball.y > DRAIN_Y;
}

// ボールの力学的エネルギー（運動 + 位置。y が下向きなので位置は -GRAVITY*y）。確かめ用
export function energyOf(ball) {
    return 0.5 * (ball.vx * ball.vx + ball.vy * ball.vy) - GRAVITY * ball.y;
}
