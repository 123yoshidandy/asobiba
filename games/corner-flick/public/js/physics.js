/**
 * 盤の物理（DOM に依存しない。ブラウザ・サーバー・テストで同じものを使う）
 * - 中心が (0,0)、x は右、y は下。盤の内側は -1000〜1000 の正方形で、四隅に穴がある
 * - 固定の時間刻み（1/240 秒）で進め、計算は四則と平方根だけ（どの環境でも同じ結果になる）
 * - 打ち駒は、盤の駒より大きくて重い
 */
export const STEP = 1 / 240;
export const HALF = 1000;
export const COIN_R = 43;
export const STRIKER_R = 56;
export const STRIKER_MASS = 2.6;
export const POCKET_AT = 920;          // 穴の中心（±この値, ±この値）
export const POCKET_R = 86;            // 駒の中心がこの距離に入ると落ちる
export const BASE_Y = 700;             // 打つ線の y
export const BASE_X = 560;             // 打つ線の端の x
export const FRICTION = 1500;
export const STOP_SPEED = 30;
export const MAX_STEPS = 1920;
export const RESTITUTION = 0.92;
export const WALL = 0.72;
export const V_MIN = 500;
export const V_MAX = 4200;
export const AIM_SPAN = 2.6;           // aim が ±1 のときの、前向きからの横の傾き

export const POCKETS = [[-POCKET_AT, -POCKET_AT], [POCKET_AT, -POCKET_AT], [-POCKET_AT, POCKET_AT], [POCKET_AT, POCKET_AT]];

const clean = (v) => Math.round(v * 100) / 100 || 0;
const round4 = (v) => Math.round(v * 10000) / 10000 || 0;
export const speedOf = (power) => V_MIN + (V_MAX - V_MIN) * power;
export const forwardOf = (seat) => (seat === 0 ? -1 : 1);

export function normalizeShot(command) {
    const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    const { pos, aim, power } = command ?? {};
    if (!inRange(pos, -1, 1)) return { error: '打つ位置が正しくありません' };
    if (!inRange(aim, -1, 1)) return { error: '向きが正しくありません' };
    if (!inRange(power, 0, 1)) return { error: '強さが正しくありません' };
    return { shot: { pos: round4(pos), aim: round4(aim), power: round4(power) } };
}

// pos は、打つ人から見て右が +
export const strikerAt = (seat, pos) => ({ x: (seat === 0 ? pos : -pos) * BASE_X || 0, y: -forwardOf(seat) * BASE_Y });

const overlaps = (coins, p, r) => coins.some(c => (c.x - p.x) ** 2 + (c.y - p.y) ** 2 < (r + COIN_R) ** 2);

// 駒と重なる位置には置けないので、いちばん近い空きにずらす
export function freePos(coins, seat, pos) {
    for (let i = 0; i <= 80; i++) {
        for (const d of i ? [i * 0.025, -i * 0.025] : [0]) {
            const p = round4(pos + d);
            if (p < -1 || p > 1) continue;
            if (!overlaps(coins, strikerAt(seat, p), STRIKER_R)) return p;
        }
    }
    return pos;
}

export function direction(seat, aim) {
    const f = forwardOf(seat);
    const x = -f * aim * AIM_SPAN;      // 打つ人から見た右
    const len = Math.sqrt(x * x + 1);
    return { x: x / len || 0, y: f / len };
}

// 点 (tx, ty) を狙う aim（後ろは狙えないので null）
export function aimAt(seat, pos, tx, ty) {
    const p = strikerAt(seat, pos);
    const f = forwardOf(seat);
    const along = (ty - p.y) * f;
    if (along <= 0) return null;
    const aim = (tx - p.x) * -f / along / AIM_SPAN;
    return aim < -1 || aim > 1 ? null : round4(aim);
}

// 中央の並べ方：赤を真ん中に、内側の6個と外側の12個を白黒交互に
export function initialCoins() {
    const d = COIN_R * 2 + 1;
    const h = Math.sqrt(3) / 2;
    const near = [[1, 0], [0.5, h], [-0.5, h], [-1, 0], [-0.5, -h], [0.5, -h]];
    const spots = [[0, 0, 'q']];
    near.forEach(([x, y], i) => spots.push([x * d, y * d, i % 2 ? 'b' : 'w']));
    near.forEach(([x, y], i) => {
        const [nx, ny] = near[(i + 1) % 6];
        spots.push([x * 2 * d, y * 2 * d, i % 2 ? 'b' : 'w']);
        spots.push([(x + nx) * d, (y + ny) * d, i % 2 ? 'w' : 'b']);
    });
    return spots.map(([x, y, c], i) => ({ id: i + 1, c, x: clean(x), y: clean(y) }));
}

// 穴から戻す駒の置き場所（中心に近い空き）
export function freeSpot(coins) {
    const d = COIN_R * 2 + 2;
    for (let ring = 0; ring <= 8; ring++) {
        for (let i = -ring; i <= ring; i++) {
            for (let j = -ring; j <= ring; j++) {
                if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
                const p = { x: clean(i * d), y: clean(j * d) };
                if (!overlaps(coins, p, COIN_R)) return p;
            }
        }
    }
    return { x: 0, y: 0 };
}

export function createSim(coins, shot, seat) {
    const list = coins.map(c => ({ id: c.id, c: c.c, x: c.x, y: c.y, vx: 0, vy: 0, r: COIN_R, m: 1, gone: false }));
    const p = strikerAt(seat, shot.pos);
    const dir = direction(seat, shot.aim);
    const speed = speedOf(shot.power);
    const striker = { id: 0, c: 's', x: p.x, y: p.y, vx: dir.x * speed, vy: dir.y * speed, r: STRIKER_R, m: STRIKER_MASS, gone: false };
    list.push(striker);
    return { coins: list, striker, step: 0, impact: 0, sunk: [] };
}

const moving = (d) => d.vx !== 0 || d.vy !== 0;
export const isMoving = (sim) => sim.coins.some(d => !d.gone && moving(d));

export function stepSim(sim) {
    sim.impact = 0;
    const list = sim.coins;
    for (const d of list) {
        if (d.gone || !moving(d)) continue;
        const speed = Math.sqrt(d.vx * d.vx + d.vy * d.vy);
        const next = speed - FRICTION * STEP;
        if (next < STOP_SPEED) {
            d.vx = 0;
            d.vy = 0;
            continue;
        }
        const k = next / speed;
        d.vx *= k;
        d.vy *= k;
        d.x += d.vx * STEP;
        d.y += d.vy * STEP;
    }
    // 動いている駒の印（番号ごとのビット。駒は打ち駒を入れて32個より少ない）。止まった駒どうしは調べない
    let active = 0;
    for (let i = 0; i < list.length; i++) if (!list[i].gone && moving(list[i])) active |= 1 << i;
    for (let i = 0; i < list.length && active; i++) {
        const a = list[i];
        if (a.gone) continue;
        for (let j = i + 1; j < list.length; j++) {
            if (!(active & (1 << i))) {
                // a が止まっているあいだは、次の動いている駒まで飛ばす
                const rest = active >>> j;
                if (!rest) break;
                j += 31 - Math.clz32(rest & -rest);
            }
            const b = list[j];
            if (b.gone) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const min = a.r + b.r;
            if (dx * dx + dy * dy >= min * min) continue;
            collide(sim, a, b);
            active = moving(a) ? active | (1 << i) : active & ~(1 << i);
            active = moving(b) ? active | (1 << j) : active & ~(1 << j);
        }
    }
    for (const d of list) {
        if (d.gone) continue;
        const ax = d.x < 0 ? -d.x : d.x;
        const ay = d.y < 0 ? -d.y : d.y;
        if (ax > POCKET_AT - POCKET_R && ay > POCKET_AT - POCKET_R
            && (ax - POCKET_AT) ** 2 + (ay - POCKET_AT) ** 2 < POCKET_R * POCKET_R) {
            d.gone = true;
            d.vx = 0;
            d.vy = 0;
            sim.sunk.push(d.id);
            continue;
        }
        const limit = HALF - d.r;
        if (ax > limit) {
            d.x = d.x > 0 ? limit : -limit;
            if (d.vx * d.x > 0) d.vx *= -WALL;
        }
        if (ay > limit) {
            d.y = d.y > 0 ? limit : -limit;
            if (d.vy * d.y > 0) d.vy *= -WALL;
        }
    }
    sim.step++;
}

function collide(sim, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d2 = dx * dx + dy * dy;
    const min = a.r + b.r;
    if (d2 >= min * min) return;
    const d = Math.sqrt(d2);
    const nx = d > 1e-9 ? dx / d : 0;
    const ny = d > 1e-9 ? dy / d : 1;
    const total = a.m + b.m;
    const push = min - d;
    a.x -= nx * push * (b.m / total);
    a.y -= ny * push * (b.m / total);
    b.x += nx * push * (a.m / total);
    b.y += ny * push * (a.m / total);
    const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (approach >= 0) return;
    const j = -(1 + RESTITUTION) * approach * (a.m * b.m / total);
    a.vx -= j / a.m * nx;
    a.vy -= j / a.m * ny;
    b.vx += j / b.m * nx;
    b.vy += j / b.m * ny;
    sim.impact = Math.max(sim.impact, j);
}

export const finishSim = (sim) => ({
    coins: sim.coins.filter(d => !d.gone && d.id).map(d => ({ id: d.id, c: d.c, x: clean(d.x), y: clean(d.y) })),
    sunk: sim.coins.filter(d => d.gone && d.id).map(d => ({ id: d.id, c: d.c })),
    striker: sim.striker.gone
});

// 1打を最後まで計算する。coins は変えない
export function runShot(coins, shot, seat) {
    const sim = createSim(coins, shot, seat);
    while (sim.step < MAX_STEPS && isMoving(sim)) stepSim(sim);
    return finishSim(sim);
}
