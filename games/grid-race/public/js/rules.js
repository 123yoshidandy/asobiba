/**
 * レーストラックの決まり（DOM に依存しない）
 * コースは方眼の点の上。前の移動に、縦横それぞれ -1・0・+1 を足した点へ進む
 * コースは種と長さから作り、ゴールまで行けることを確かめる
 * 車は { x, y, vx, vy }。y は上がゴール（小さいほど先）
 */

import { createRandom } from './random.js';

export const WIDTH = 13;
export const LENGTHS = { short: 17, standard: 23 };
export const LENGTH_CHOICES = Object.keys(LENGTHS);
export const GOAL_Y = 1;
export const MAX_CARS = 4;
export const COMMAND_FIELDS = { move: ['ax', 'ay'] };
export const ACCELS = [-1, 0, 1].flatMap(ay => [-1, 0, 1].map(ax => [ax, ay]));

export const isRoad = (track, x, y) => y >= 0 && y < track.h && x >= 0 && x < track.w && track.rows[y][x] === '.';
export const startY = (track) => track.h - 2;

// (x, y) から (x + dx, y + dy) への線。'goal'（ゴール線を越えた）・'ok'・'out'（コースの外）
export function traceMove(track, x, y, dx, dy) {
    const n = Math.max(Math.abs(dx), Math.abs(dy)) * 4;
    for (let k = 1; k <= n; k++) {
        const px = Math.round(x + (dx * k) / n);
        const py = Math.round(y + (dy * k) / n);
        if (!isRoad(track, px, py)) return 'out';
        if (py <= GOAL_Y) return 'goal';
    }
    return 'ok';
}

// ゴール線を越えるまでの、その手の中の割合（小さいほど早くゴールした）
export const crossing = (y, dy) => (dy < 0 ? Math.min(1, (y - GOAL_Y) / -dy) : 1);

// 車 car が加速 (ax, ay) で進んだときの結果。others は、ほかの車（ゴールした車は除く）
export function moveResult(track, car, ax, ay, others = []) {
    const vx = car.vx + ax;
    const vy = car.vy + ay;
    const x = car.x + vx;
    const y = car.y + vy;
    let kind = traceMove(track, car.x, car.y, vx, vy);
    if (kind === 'ok' && others.some(o => o.x === x && o.y === y)) kind = 'car';
    // ぶつかると、速さ（縦横の大きいほう）と同じ回数だけ休む
    const rest = kind === 'out' || kind === 'car' ? Math.min(4, Math.max(1, Math.abs(vx), Math.abs(vy))) : 0;
    return { kind, x, y, vx, vy, rest };
}

// 線分の中心線のまわりを道にする
function draw(seed, h) {
    const random = createRandom(seed);
    const w = WIDTH;
    const points = [[6, h - 1], [6, h - 3]];
    let left = random() < 0.5;
    for (let y = h - 7; y > 4; y -= 4 + Math.floor(random() * 2)) {
        const x = left ? 2 + Math.floor(random() * 3) : w - 3 - Math.floor(random() * 3);
        points.push([x, y]);
        left = !left;
    }
    points.push([left ? 4 : 8, 2], [left ? 4 : 8, 0]);
    const grid = Array.from({ length: h }, () => Array(w).fill('#'));
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            for (let i = 1; i < points.length; i++) {
                const [ax, ay] = points[i - 1];
                const [bx, by] = points[i];
                const dx = bx - ax;
                const dy = by - ay;
                const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
                if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= 1.9) {
                    grid[y][x] = '.';
                    break;
                }
            }
        }
    }
    // 出発の列は、4台が並べる幅にする
    for (let x = 4; x <= 8; x++) grid[h - 2][x] = '.';
    return { w, h, rows: grid.map(r => r.join('')) };
}

// 出発の位置から、速さを変えながらゴールまで行けるか
export function reachable(track) {
    const seen = new Set();
    let now = [{ x: 6, y: startY(track), vx: 0, vy: 0 }];
    while (now.length) {
        const next = [];
        for (const car of now) {
            for (const [ax, ay] of ACCELS) {
                const r = moveResult(track, car, ax, ay);
                if (r.kind === 'goal') return true;
                if (r.kind !== 'ok' || Math.abs(r.vx) > 4 || Math.abs(r.vy) > 4) continue;
                const key = `${r.x},${r.y},${r.vx},${r.vy}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    next.push(r);
                }
            }
        }
        now = next;
    }
    return false;
}

export function createTrack(seed, length = 'standard') {
    const h = LENGTHS[length] ?? LENGTHS.standard;
    for (let i = 0; i < 20; i++) {
        const track = draw((seed + i * 7919) >>> 0, h);
        if (reachable(track)) return track;
    }
    // ここには来ないはずだが、念のためまっすぐのコースにする
    return { w: WIDTH, h, rows: Array(h).fill('####.....####') };
}

// 台数ごとの出発の列
export const startColumns = (count) => [[6], [5, 7], [4, 6, 8], [4, 5, 7, 8]][count - 1];

const distances = new WeakMap();

// 道の点から、ゴールまでの近さ（道なりの歩数）。手数の上限になったときの順位に使う
export function roadDistance(track, x, y) {
    let table = distances.get(track);
    if (!table) {
        table = new Map();
        let now = [];
        for (let gx = 0; gx < track.w; gx++) for (let gy = 0; gy <= GOAL_Y; gy++) if (isRoad(track, gx, gy)) now.push([gx, gy]);
        now.forEach(([px, py]) => table.set(py * track.w + px, 0));
        for (let d = 1; now.length; d++) {
            const next = [];
            for (const [px, py] of now) {
                for (const [ax, ay] of ACCELS) {
                    const nx = px + ax;
                    const ny = py + ay;
                    const key = ny * track.w + nx;
                    if (isRoad(track, nx, ny) && !table.has(key)) {
                        table.set(key, d);
                        next.push([nx, ny]);
                    }
                }
            }
            now = next;
        }
        distances.set(track, table);
    }
    return table.get(y * track.w + x) ?? 999;
}
