/**
 * ミニゴルフのボールの物理（DOM に触れない）
 * - 固定の時間刻み（DT = 1/120 秒）で進める。描画の速さには依存しない
 * - 壁は線分（外枠と島の辺）。ボールは半径 BALL_R の円で、刻みごとに「動く円と線分の当たり」を連続で調べる（すり抜けない）
 * - 摩擦は一定の減速、砂は強い減速、斜面は加速、ブースターは一定方向への加速、風車は回る羽根（刻みごとの角度から決まる）
 * - 水たまりに入れば「水」、カップの上をゆっくり通れば「カップイン」、速さが落ちれば「停止」
 * - 結果は決定的：同じ入力は同じ結果になる。三角関数は、実行環境で結果がずれないよう、自前の多項式を使う
 */

export const DT = 1 / 120;          // 1刻みの秒数
export const WORLD_W = 160;         // コースの幅（長い辺は横。縦持ちの画面では回して描く）
export const WORLD_H = 100;
export const BALL_R = 1.6;          // ボールの半径
export const CUP_R = 2.6;           // カップの半径
export const MAX_SHOT_SPEED = 150;  // 強さ 100% で打ったときの初速
const MU = 52;                      // 転がり摩擦の減速（単位/秒²）
const SAND_MU = 250;                // 砂の上の減速
const STOP_SPEED = 2.5;             // これより遅く、斜面にも押されなければ停止
const CUP_SPEED = 60;               // これより遅ければ、カップの上でカップインする
const WALL_E = 0.8;                 // 壁の反発係数
const MILL_E = 0.9;                 // 風車の羽根の反発係数
const BOOST_ACCEL = 600;            // ブースターの加速
const BOOST_MAX = 130;              // ブースターで出る速さの上限（進行方向の成分）
const MAX_SPEED = 220;              // 速さの上限（どんな仕掛けでも超えない）
const MAX_TICKS = 120 * 30;         // 1打で進める刻みの上限（30秒）
const SAMPLE_EVERY = 2;             // 軌道を記録する刻みの間隔（60Hz）
const MILL_BLADE = 1.0;             // 風車の羽根の太さの半分
const MILL_HUB = 2.4;               // 風車の中心の円の半径
const HIT_MIN_SPEED = 10;           // これより遅い当たりは、音の印に残さない

// ---- 三角関数（四則演算だけ。実行環境によらず同じ値になる） ----

const TWO_PI = 6.283185307179586;
const PI = 3.141592653589793;

function reduce(x) {
    return x - TWO_PI * Math.round(x / TWO_PI);
}

export function sinT(angle) {
    const x = reduce(angle);
    const x2 = x * x;
    let term = x;
    let sum = x;
    for (let k = 1; k <= 13; k++) {
        term = -term * x2 / ((2 * k) * (2 * k + 1));
        sum += term;
    }
    return sum;
}

export function cosT(angle) {
    const x = reduce(angle);
    const x2 = x * x;
    let term = 1;
    let sum = 1;
    for (let k = 1; k <= 13; k++) {
        term = -term * x2 / ((2 * k - 1) * (2 * k));
        sum += term;
    }
    return sum;
}

// 角度（ラジアン）を (-π, π] に収め、1/1000 に丸める（記録する値）
export function normalizeAngle(angle) {
    let a = reduce(angle);
    if (a <= -PI) a += TWO_PI;
    return Math.round(a * 1000) / 1000;
}

export const normalizePower = (power) => Math.round(Math.min(1, Math.max(0, power)) * 100) / 100;

// 角度と強さ（0〜1）から、初速（x, y）
export function shotVelocity(angle, power) {
    const speed = power * MAX_SHOT_SPEED;
    return [cosT(angle) * speed, sinT(angle) * speed];
}

// ---- 図形（SVG のパスを多角形にする） ----

// "M x y L x y H x V y Z" の形のパスを、多角形（[x, y] の配列）の配列にする。曲線は使わない
export function parsePath(d) {
    const tokens = String(d).match(/[MLHVZmlhvz]|-?\d+(?:\.\d+)?/g) ?? [];
    const polys = [];
    let current = null;
    let cx = 0;
    let cy = 0;
    let i = 0;
    const num = () => Number(tokens[i++]);
    while (i < tokens.length) {
        const cmd = tokens[i++];
        if (cmd === 'M') {
            cx = num(); cy = num();
            current = [[cx, cy]];
            polys.push(current);
        } else if (cmd === 'L') {
            cx = num(); cy = num();
            current.push([cx, cy]);
        } else if (cmd === 'H') {
            cx = num();
            current.push([cx, cy]);
        } else if (cmd === 'V') {
            cy = num();
            current.push([cx, cy]);
        } else if (cmd === 'Z') {
            current = null;
        } else {
            throw new Error(`パスの命令 ${cmd} は使えません`);
        }
    }
    return polys.filter(poly => poly.length >= 3);
}

export function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

const boxOf = (poly) => {
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (const [x, y] of poly) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    return { minX, minY, maxX, maxY };
};

const zoneOf = (poly, extra = {}) => ({ poly, ...boxOf(poly), ...extra });
const inZone = (z, x, y) => x >= z.minX && x <= z.maxX && y >= z.minY && y <= z.maxY && pointInPolygon(x, y, z.poly);

// ---- コースの用意（データから、物理に使う形を作る） ----

const compiled = new WeakMap();

/**
 * コースのデータ（courses.js の1ホール）から、物理に使う形を作る（同じデータなら同じものを返す）
 * 壁は、外枠と島のすべての辺
 */
export function compileHole(def) {
    const cached = compiled.get(def);
    if (cached) return cached;
    const outlines = parsePath(def.outline);
    const islands = (def.islands ?? []).flatMap(parsePath);
    const segments = [];
    for (const poly of [...outlines, ...islands]) {
        for (let i = 0; i < poly.length; i++) {
            const [ax, ay] = poly[i];
            const [bx, by] = poly[(i + 1) % poly.length];
            const len = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
            if (len < 1e-9) continue;
            const ex = (bx - ax) / len;
            const ey = (by - ay) / len;
            segments.push({ ax, ay, bx, by, ex, ey, nx: -ey, ny: ex, len });
        }
    }
    const n = segments.length;
    const wall = {
        n,
        ax: new Float64Array(n), ay: new Float64Array(n), bx: new Float64Array(n), by: new Float64Array(n),
        ex: new Float64Array(n), ey: new Float64Array(n), nx: new Float64Array(n), ny: new Float64Array(n), len: new Float64Array(n),
        minX: new Float64Array(n), maxX: new Float64Array(n), minY: new Float64Array(n), maxY: new Float64Array(n)
    };
    segments.forEach((s, i) => {
        wall.ax[i] = s.ax; wall.ay[i] = s.ay; wall.bx[i] = s.bx; wall.by[i] = s.by;
        wall.ex[i] = s.ex; wall.ey[i] = s.ey; wall.nx[i] = s.nx; wall.ny[i] = s.ny; wall.len[i] = s.len;
        wall.minX[i] = Math.min(s.ax, s.bx); wall.maxX[i] = Math.max(s.ax, s.bx);
        wall.minY[i] = Math.min(s.ay, s.by); wall.maxY[i] = Math.max(s.ay, s.by);
    });
    const hole = {
        def,
        par: def.par,
        tee: def.tee,
        cup: def.cup,
        route: def.route,
        wall,
        segments,
        outlines,
        islands,
        sand: (def.sand ?? []).flatMap(parsePath).map(p => zoneOf(p)),
        water: (def.water ?? []).flatMap(parsePath).map(p => zoneOf(p)),
        slopes: (def.slopes ?? []).flatMap(s => parsePath(s.path).map(p => zoneOf(p, { ax: s.ax, ay: s.ay }))),
        boosters: (def.boosters ?? []).flatMap(b => parsePath(b.path).map(p => zoneOf(p, { dx: b.dx, dy: b.dy }))),
        wind: def.wind ?? null,
        mills: (def.mills ?? []).map(m => ({ cx: m.cx, cy: m.cy, arms: m.arms ?? 2, length: m.length, omega: m.omega, phase: m.phase ?? 0 }))
    };
    compiled.set(def, hole);
    return hole;
}

// 風車の羽根の角度（刻み clock のとき）
export const millAngle = (mill, clock) => mill.phase + mill.omega * clock * DT;

// ボールがコースの中にあるか（外枠の中で、島の外）
export function insideCourse(hole, x, y) {
    if (!hole.outlines.some(poly => pointInPolygon(x, y, poly))) return false;
    return !hole.islands.some(poly => pointInPolygon(x, y, poly));
}

// ---- 当たり（動く円と線分） ----

// 点 (px, py) から (dx, dy) 動く、半径 r の円が、壁に最初に当たる時刻 t（0〜1）と法線。当たらなければ t は 2
const hit = { t: 2, nx: 0, ny: 0 };

function sweepWalls(w, px, py, dx, dy, r) {
    hit.t = 2;
    const loX = Math.min(px, px + dx) - r;
    const hiX = Math.max(px, px + dx) + r;
    const loY = Math.min(py, py + dy) - r;
    const hiY = Math.max(py, py + dy) + r;
    const a = dx * dx + dy * dy;
    for (let i = 0; i < w.n; i++) {
        if (w.maxX[i] < loX || w.minX[i] > hiX || w.maxY[i] < loY || w.minY[i] > hiY) continue;
        // 線分の面（両側）
        const nx = w.nx[i];
        const ny = w.ny[i];
        const s0 = (px - w.ax[i]) * nx + (py - w.ay[i]) * ny;
        const dn = dx * nx + dy * ny;
        const side = s0 >= 0 ? 1 : -1;
        if (side * dn < 0) {
            let t = (side * r - s0) / dn;
            if (t < 0) t = 0; // すでに食い込んでいるなら、すぐ当たる
            if (t <= 1 && t < hit.t) {
                const u = (px + dx * t - w.ax[i]) * w.ex[i] + (py + dy * t - w.ay[i]) * w.ey[i];
                if (u >= 0 && u <= w.len[i] && (t > 0 || side * s0 < r)) {
                    hit.t = t; hit.nx = side * nx; hit.ny = side * ny;
                }
            }
        }
        // 端の円
        for (let k = 0; k < 2; k++) {
            const ex = k === 0 ? w.ax[i] : w.bx[i];
            const ey = k === 0 ? w.ay[i] : w.by[i];
            const fx = px - ex;
            const fy = py - ey;
            const b = fx * dx + fy * dy;
            if (b >= 0) continue; // 離れていく
            const c = fx * fx + fy * fy - r * r;
            let t;
            if (c <= 0) {
                t = 0;
            } else {
                const disc = b * b - a * c;
                if (disc < 0 || a === 0) continue;
                t = (-b - Math.sqrt(disc)) / a;
            }
            if (t >= 0 && t <= 1 && t < hit.t) {
                const qx = px + dx * t - ex;
                const qy = py + dy * t - ey;
                const ql = Math.sqrt(qx * qx + qy * qy) || 1;
                hit.t = t; hit.nx = qx / ql; hit.ny = qy / ql;
            }
        }
    }
    return hit.t <= 1;
}

// 点 (px, py) と線分 (ax, ay)-(bx, by) の、いちばん近い点までの距離（と、その点）
const nearest = { x: 0, y: 0 };
function nearestOnSegment(px, py, ax, ay, bx, by) {
    const ex = bx - ax;
    const ey = by - ay;
    const l2 = ex * ex + ey * ey;
    let t = l2 === 0 ? 0 : ((px - ax) * ex + (py - ay) * ey) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    nearest.x = ax + ex * t;
    nearest.y = ay + ey * t;
    return Math.sqrt((px - nearest.x) ** 2 + (py - nearest.y) ** 2);
}

// ---- 1打 ----

/**
 * 1打ぶんの物理を進める
 * start: { x, y }、shot: { angle, power }、clock: 風車の時計（刻み）
 * record: false なら軌道と音の印を作らない（CPU が何通りも試すときに速くする）
 * onTick: 刻みごとに onTick(vx, vy, x, y) を呼ぶ（テストが、速さの推移を見るため）
 * 結果：{ result, x, y, ticks, clock, path, hits }
 *   result：'rest'（止まった）・'cup'（カップイン）・'water'（水たまり）・'oob'（コースの外に出た。起きないはずの保険）
 *   path：[x, y, x, y, …]（SAMPLE_EVERY 刻みごと）、hits：[[path の何番目の点か, 'wall' | 'mill' | 'boost' | 'sand']]
 */
export function simulateShot(hole, start, shot, clock = 0, { record = true, onTick = null } = {}) {
    let x = start.x;
    let y = start.y;
    let [vx, vy] = shotVelocity(shot.angle, shot.power);
    const w = hole.wall;
    const cup = hole.cup;
    const path = record ? [round2(x), round2(y)] : null;
    const hits = [];
    let ticks = 0;
    let result = 'rest';
    let inSand = false;
    let onBoost = false;

    // 風車の羽根の向き（刻みごとに回す）
    const mills = hole.mills;

    for (; ticks < MAX_TICKS; ticks++) {
        // 場所の効果
        let mu = MU;
        let sax = hole.wind?.ax ?? 0;
        let say = hole.wind?.ay ?? 0;
        let sand = false;
        for (const z of hole.sand) if (inZone(z, x, y)) { sand = true; break; }
        if (sand) mu = SAND_MU;
        for (const z of hole.slopes) if (inZone(z, x, y)) { sax += z.ax; say += z.ay; }
        let boost = false;
        for (const z of hole.boosters) {
            if (!inZone(z, x, y)) continue;
            boost = true;
            const along = vx * z.dx + vy * z.dy;
            if (along < BOOST_MAX) {
                const add = Math.min(BOOST_ACCEL * DT, BOOST_MAX - along);
                vx += z.dx * add;
                vy += z.dy * add;
            }
        }
        if (record) {
            if (sand && !inSand) hits.push([path.length / 2 - 1, 'sand']);
            if (boost && !onBoost) hits.push([path.length / 2 - 1, 'boost']);
        }
        inSand = sand;
        onBoost = boost;
        vx += sax * DT;
        vy += say * DT;
        // 摩擦（速さを減らす。止まるときは 0）
        let speed = Math.sqrt(vx * vx + vy * vy);
        if (speed > 0) {
            const next = speed - mu * DT;
            if (next <= 0) {
                vx = 0; vy = 0; speed = 0;
            } else {
                const k = next / speed;
                vx *= k; vy *= k; speed = next;
            }
        }
        if (speed > MAX_SPEED) {
            const k = MAX_SPEED / speed;
            vx *= k; vy *= k; speed = MAX_SPEED;
        }
        // 停止：遅く、斜面にも押されない
        if (speed < STOP_SPEED && Math.sqrt(sax * sax + say * say) <= mu) {
            vx = 0; vy = 0;
            break;
        }

        // 動く（壁に当たったら跳ね返り、残りの時間で動き続ける）
        let rem = 1;
        for (let iter = 0; iter < 6 && rem > 1e-9; iter++) {
            const dx = vx * DT * rem;
            const dy = vy * DT * rem;
            if (!sweepWalls(w, x, y, dx, dy, BALL_R)) {
                x += dx; y += dy;
                break;
            }
            const t = hit.t;
            x += dx * t; y += dy * t;
            const nx = hit.nx;
            const ny = hit.ny;
            const vn = vx * nx + vy * ny;
            if (vn < 0) {
                if (record && -vn > HIT_MIN_SPEED) hits.push([path.length / 2 - 1, 'wall']);
                vx -= (1 + WALL_E) * vn * nx;
                vy -= (1 + WALL_E) * vn * ny;
            }
            x += nx * 1e-5; y += ny * 1e-5;
            rem *= 1 - t;
            if (iter === 5) { vx = 0; vy = 0; }
        }

        // 風車（羽根の向きは、いまの刻みで決まる）
        for (const mill of mills) {
            const theta = millAngle(mill, clock + ticks);
            const omega = mill.omega;
            // 中心の円
            let dist = Math.sqrt((x - mill.cx) ** 2 + (y - mill.cy) ** 2);
            if (dist < BALL_R + MILL_HUB) {
                const nx = dist > 1e-9 ? (x - mill.cx) / dist : 1;
                const ny = dist > 1e-9 ? (y - mill.cy) / dist : 0;
                const vn = vx * nx + vy * ny;
                if (vn < 0) {
                    if (record && -vn > HIT_MIN_SPEED) hits.push([path.length / 2 - 1, 'mill']);
                    vx -= (1 + MILL_E) * vn * nx;
                    vy -= (1 + MILL_E) * vn * ny;
                }
                x = mill.cx + nx * (BALL_R + MILL_HUB + 1e-4);
                y = mill.cy + ny * (BALL_R + MILL_HUB + 1e-4);
            }
            for (let k = 0; k < mill.arms; k++) {
                const ang = theta + (k * TWO_PI) / mill.arms;
                const tx = mill.cx + cosT(ang) * mill.length;
                const ty = mill.cy + sinT(ang) * mill.length;
                dist = nearestOnSegment(x, y, mill.cx, mill.cy, tx, ty);
                if (dist >= BALL_R + MILL_BLADE) continue;
                let nx;
                let ny;
                if (dist > 1e-9) {
                    nx = (x - nearest.x) / dist;
                    ny = (y - nearest.y) / dist;
                } else {
                    nx = -sinT(ang); ny = cosT(ang);
                }
                // 羽根のその場所の速さ（中心からの距離 × 角速度、回る向きに垂直）
                const rx = nearest.x - mill.cx;
                const ry = nearest.y - mill.cy;
                const bvx = -omega * ry;
                const bvy = omega * rx;
                const rvx = vx - bvx;
                const rvy = vy - bvy;
                const vn = rvx * nx + rvy * ny;
                if (vn < 0) {
                    if (record && -vn > HIT_MIN_SPEED) hits.push([path.length / 2 - 1, 'mill']);
                    vx = bvx + rvx - (1 + MILL_E) * vn * nx;
                    vy = bvy + rvy - (1 + MILL_E) * vn * ny;
                }
                x = nearest.x + nx * (BALL_R + MILL_BLADE + 1e-4);
                y = nearest.y + ny * (BALL_R + MILL_BLADE + 1e-4);
            }
        }
        const sp = Math.sqrt(vx * vx + vy * vy);
        if (sp > MAX_SPEED) {
            vx *= MAX_SPEED / sp; vy *= MAX_SPEED / sp;
        }
        if (onTick) onTick(vx, vy, x, y);

        if (record && (ticks + 1) % SAMPLE_EVERY === 0) path.push(round2(x), round2(y));

        // 水たまり・コースの外
        let wet = false;
        for (const z of hole.water) if (inZone(z, x, y)) { wet = true; break; }
        if (wet) { result = 'water'; ticks++; break; }
        if (!insideCourse(hole, x, y)) { result = 'oob'; ticks++; break; }
        // カップ
        const cdx = x - cup[0];
        const cdy = y - cup[1];
        if (cdx * cdx + cdy * cdy < CUP_R * CUP_R && Math.sqrt(vx * vx + vy * vy) < CUP_SPEED) {
            result = 'cup';
            ticks++;
            break;
        }
    }
    if (result === 'cup') {
        x = cup[0]; y = cup[1];
    }
    if (record) path.push(round2(x), round2(y));
    return { result, x, y, ticks, clock: clock + ticks, path, hits };
}

const round2 = (v) => Math.round(v * 100) / 100;

// ---- 見通し（CPU とヒントが使う） ----

// 点 a から点 b へ、半径 r の円が壁に当たらず進めるか（水たまりは見ない）
export function lineClear(hole, ax, ay, bx, by, r = BALL_R) {
    const dx = bx - ax;
    const dy = by - ay;
    return !sweepWalls(hole.wall, ax, ay, dx, dy, r);
}

// 水たまりを避けて進めるか（線を細かく区切って調べる）
export function lineDry(hole, ax, ay, bx, by) {
    if (!hole.water.length) return true;
    const n = Math.max(2, Math.ceil(Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2) / 2));
    for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n;
        const y = ay + ((by - ay) * i) / n;
        if (hole.water.some(z => inZone(z, x, y))) return false;
    }
    return true;
}

// 経路（route）に沿って、点からカップまでの道のり（経路の最も近い所に射影して測る）
export function routeRemaining(hole, x, y) {
    const route = hole.route;
    let best = Infinity;
    let bestAlong = 0;
    let acc = 0;
    const lens = [];
    for (let i = 0; i < route.length - 1; i++) {
        lens.push(Math.sqrt((route[i + 1][0] - route[i][0]) ** 2 + (route[i + 1][1] - route[i][1]) ** 2));
    }
    const total = lens.reduce((a, b) => a + b, 0);
    for (let i = 0; i < route.length - 1; i++) {
        const [ax, ay] = route[i];
        const [bx, by] = route[i + 1];
        const d = nearestOnSegment(x, y, ax, ay, bx, by);
        if (d < best) {
            best = d;
            bestAlong = acc + Math.sqrt((nearest.x - ax) ** 2 + (nearest.y - ay) ** 2);
        }
        acc += lens[i];
    }
    return Math.max(0, total - bestAlong) + best * 0.5;
}

// 経路の上の、距離 along の場所
export function routePoint(hole, along) {
    const route = hole.route;
    let rest = along;
    for (let i = 0; i < route.length - 1; i++) {
        const [ax, ay] = route[i];
        const [bx, by] = route[i + 1];
        const len = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
        if (rest <= len || i === route.length - 2) {
            const k = len === 0 ? 0 : Math.min(1, rest / len);
            return [ax + (bx - ax) * k, ay + (by - ay) * k];
        }
        rest -= len;
    }
    return route[route.length - 1];
}

export const routeLength = (hole) => {
    let total = 0;
    for (let i = 0; i < hole.route.length - 1; i++) {
        total += Math.sqrt((hole.route[i + 1][0] - hole.route[i][0]) ** 2 + (hole.route[i + 1][1] - hole.route[i][1]) ** 2);
    }
    return total;
};

export { MU, SAND_MU, STOP_SPEED, CUP_SPEED, MAX_TICKS, TWO_PI };
