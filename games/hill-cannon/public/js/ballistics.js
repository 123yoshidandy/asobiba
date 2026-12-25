/**
 * 弾の飛び方と地形（DOM に依存しない）
 * - 端末とサーバーで同じ結果になるように、四則と平方根と丸めだけを使う。三角関数は1度きざみの表を持つ
 * - 座標は横 0〜1000、高さは地面が下（y は上が正）。地形は横 4 ごとの高さ（整数）の並び
 */
import { shuffle } from './random.js';

export const WIDTH = 1000;
export const COL = 4;
export const COLS = WIDTH / COL + 1;
export const GRAVITY = 200;
export const WIND_ACCEL = 4;
export const SPEED = 5;
export const DT = 1 / 120;
export const MAX_STEPS = 3000;
export const HIT_R = 16;
export const FLOOR = 20;
export const MIN_ANGLE = 5;
export const MAX_ANGLE = 175;
export const MIN_POWER = 10;
export const MAX_POWER = 100;
export const SHELLS = {
    normal: { name: '通常弾', radius: 42, damage: 40 },
    big: { name: '大玉', radius: 68, damage: 55 }
};

const SIN = [
    0, 0.017452, 0.034899, 0.052336, 0.069756, 0.087156, 0.104528, 0.121869, 0.139173, 0.156434,
    0.173648, 0.190809, 0.207912, 0.224951, 0.241922, 0.258819, 0.275637, 0.292372, 0.309017, 0.325568,
    0.34202, 0.358368, 0.374607, 0.390731, 0.406737, 0.422618, 0.438371, 0.45399, 0.469472, 0.48481,
    0.5, 0.515038, 0.529919, 0.544639, 0.559193, 0.573576, 0.587785, 0.601815, 0.615661, 0.62932,
    0.642788, 0.656059, 0.669131, 0.681998, 0.694658, 0.707107, 0.71934, 0.731354, 0.743145, 0.75471,
    0.766044, 0.777146, 0.788011, 0.798636, 0.809017, 0.819152, 0.829038, 0.838671, 0.848048, 0.857167,
    0.866025, 0.87462, 0.882948, 0.891007, 0.898794, 0.906308, 0.913545, 0.920505, 0.927184, 0.93358,
    0.939693, 0.945519, 0.951057, 0.956305, 0.961262, 0.965926, 0.970296, 0.97437, 0.978148, 0.981627,
    0.984808, 0.987688, 0.990268, 0.992546, 0.994522, 0.996195, 0.997564, 0.99863, 0.999391, 0.999848, 1
];

// 角度は 0（右）〜180（左）の整数
export const sinDeg = (a) => SIN[a <= 90 ? a : 180 - a];
export const cosDeg = (a) => (a <= 90 ? SIN[90 - a] : -SIN[a - 90]);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sq = (v) => v * v;

export function heightAt(heights, x) {
    const at = clamp(x, 0, WIDTH) / COL;
    const i = Math.min(COLS - 2, Math.floor(at));
    return heights[i] + (heights[i + 1] - heights[i]) * (at - i);
}

const BASES = { 2: [110, 890], 3: [90, 500, 910], 4: [80, 360, 640, 920] };

/** 地形と砲台の位置を作る。砲台の間には丘を盛る */
export function createField(random, count) {
    const xs = shuffle(BASES[count].map(x => Math.round(x + (random() - 0.5) * 50)), random);
    const sorted = [...xs].sort((a, b) => a - b);
    const knots = Array.from({ length: 9 }, () => 90 + random() * 170);
    const hills = sorted.slice(1).map((x, i) => ({
        x: (x + sorted[i]) / 2 + (random() - 0.5) * 40,
        half: (x - sorted[i]) * (0.2 + random() * 0.15),
        top: (count === 2 ? 110 : 60) + random() * (count === 2 ? 130 : 110)
    }));
    const heights = [];
    for (let i = 0; i < COLS; i++) {
        const x = i * COL;
        const k = Math.min(7, Math.floor(x / 125));
        const t = x / 125 - k;
        let h = knots[k] + (knots[k + 1] - knots[k]) * t * t * (3 - 2 * t);
        for (const hill of hills) {
            const d = (x - hill.x) / hill.half;
            if (d > -1 && d < 1) h += hill.top * sq(1 - d * d);
        }
        heights.push(Math.round(clamp(h, 60, 440)));
    }
    // 砲台の足もとは平らにする
    for (const x of xs) {
        const mid = Math.round(x / COL);
        for (let i = mid - 5; i <= mid + 5; i++) if (i >= 0 && i < COLS) heights[i] = heights[mid];
    }
    return { heights, tanks: xs.map(x => ({ x, y: Math.round(heightAt(heights, x)) })) };
}

/** 弾を飛ばす。tanks は { x, y, hp }。当たった点（外へ出たら null）と、通った点を返す */
export function fly(heights, tanks, shooter, angle, power, wind, { trail = false } = {}) {
    const from = tanks[shooter];
    let x = from.x + cosDeg(angle) * 22;
    let y = from.y + 10 + sinDeg(angle) * 22;
    let vx = cosDeg(angle) * power * SPEED;
    let vy = sinDeg(angle) * power * SPEED;
    const points = trail ? [[from.x, from.y + 10], [x, y]] : null;
    const near = tanks.filter(t => t.hp > 0);
    for (let step = 1; step <= MAX_STEPS; step++) {
        vx += wind * WIND_ACCEL * DT;
        vy -= GRAVITY * DT;
        x += vx * DT;
        y += vy * DT;
        if (trail && step % 4 === 0) points.push([x, y]);
        if (x < 0 || x > WIDTH) return { point: null, points };
        let hit = y <= heightAt(heights, x) || y <= 0;
        if (!hit) {
            for (const t of near) {
                if ((t !== from || step > 30) && sq(x - t.x) + sq(y - t.y - 8) <= HIT_R * HIT_R) { hit = true; break; }
            }
        }
        if (hit) {
            const point = { x, y: Math.max(0, y) };
            if (trail) points.push([point.x, point.y]);
            return { point, points };
        }
    }
    return { point: null, points };
}

/** 爆発の傷。直撃は満点、離れるほど減る */
export function blastDamage(tank, point, shell) {
    if (!point || tank.hp <= 0) return 0;
    const d = Math.sqrt(sq(point.x - tank.x) + sq(point.y - tank.y - 8));
    if (d >= shell.radius + HIT_R) return 0;
    return Math.max(1, Math.round(shell.damage * (1 - Math.max(0, d - HIT_R) / shell.radius)));
}

/** 丸くえぐる。上の土は落ちる */
export function carve(heights, point, radius) {
    return heights.map((h, i) => {
        const dx = i * COL - point.x;
        if (dx <= -radius || dx >= radius) return h;
        const half = Math.sqrt(radius * radius - dx * dx);
        const low = point.y - half;
        if (h <= low || h <= FLOOR) return h;
        const cut = Math.min(h, point.y + half) - low;
        return Math.max(FLOOR, Math.round(h - cut));
    });
}
