/**
 * 積み上げのための小さな物理（DOM に触れない）。y は上が正
 *
 * 同じ並びと同じ操作なら、どの端末でも同じ結果になるように、
 * 刻みは固定・調べる順は固定・計算は四則と平方根だけ（三角関数は使わない）
 * 物は凸の多角形の組。当たりは分離軸で調べて、撃力を順に当てて解く
 */

export const DT = 1 / 120;
const GRAVITY = 900;
const ITERATIONS = 12;
const FRICTION = 0.7;
const BETA = 0.15;          // めり込みを戻す割合
const SLOP = 0.4;           // 許すめり込み
const MARGIN = 0.3;         // これより近ければ接点にする
const MAX_SPEED = 600;
const MAX_SPIN = 8;

// 15 度ずつ 24 通りの向き（cos, sin）。平方根だけで作る
const QUARTER = [1, (Math.sqrt(6) + Math.sqrt(2)) / 4, Math.sqrt(3) / 2, Math.sqrt(2) / 2, 0.5, (Math.sqrt(6) - Math.sqrt(2)) / 4];
export const ORIENTATIONS = Array.from({ length: 24 }, (_, k) => {
    const q = (k / 6) | 0;
    const i = k % 6;
    const c = QUARTER[i];
    const s = i === 0 ? 0 : QUARTER[6 - i];
    return Object.freeze([[c, s], [-s, c], [-c, -s], [s, -c]][q]);
});

// 多角形（反時計回り）の面積・重心・原点まわりの慣性モーメント（密度 1）
export function polygonProps(points) {
    let area = 0, cx = 0, cy = 0, inertia = 0;
    for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        const cross = x1 * y2 - x2 * y1;
        area += cross / 2;
        cx += (x1 + x2) * cross / 6;
        cy += (y1 + y2) * cross / 6;
        inertia += cross * (x1 * x1 + x1 * x2 + x2 * x2 + y1 * y1 + y1 * y2 + y2 * y2) / 12;
    }
    return { area, cx: cx / area, cy: cy / area, inertia };
}

// 凸の多角形の組を、重心を原点にした形にする
export function makeShape(polygons) {
    let area = 0, mx = 0, my = 0, inertia = 0;
    for (const p of polygons) {
        const props = polygonProps(p);
        area += props.area;
        mx += props.cx * props.area;
        my += props.cy * props.area;
        inertia += props.inertia;
    }
    const cx = mx / area;
    const cy = my / area;
    const parts = polygons.map(p => p.map(([x, y]) => [x - cx, y - cy]));
    const radius = Math.sqrt(Math.max(...parts.flat().map(([x, y]) => x * x + y * y)));
    return { parts, mass: area, inertia: inertia - area * (cx * cx + cy * cy), radius, offset: [cx, cy] };
}

// 物の今の位置での頂点と、面の外向きの向き
// 毎刻み呼ぶので、配列を作る回数を抑えて書く。world は毎回作り直す（局面の写しと共有するため、中身は書き換えない）
export function place(body) {
    const { c, s, x, y } = body;
    const parts = body.shape.parts;
    const world = new Array(parts.length);
    for (let k = 0; k < parts.length; k++) {
        const part = parts[k];
        const count = part.length;
        const v = new Array(count);
        const n = new Array(count);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < count; i++) {
            const px = part[i][0], py = part[i][1];
            const wx = x + c * px - s * py;
            const wy = y + s * px + c * py;
            v[i] = [wx, wy];
            if (wx < minX) minX = wx;
            if (wx > maxX) maxX = wx;
            if (wy < minY) minY = wy;
            if (wy > maxY) maxY = wy;
        }
        for (let i = 0; i < count; i++) {
            const a = v[i];
            const b = v[i + 1 === count ? 0 : i + 1];
            const ex = b[0] - a[0];
            const ey = b[1] - a[1];
            const len = Math.sqrt(ex * ex + ey * ey);
            n[i] = [ey / len, -ex / len];
        }
        world[k] = { v, n, minX, minY, maxX, maxY };
    }
    body.world = world;
    return body;
}

export function createBody(shape, x, y, orientation = 0, fixed = false) {
    const [c, s] = ORIENTATIONS[orientation];
    return place({ shape, x, y, c, s, vx: 0, vy: 0, w: 0, im: fixed ? 0 : 1 / shape.mass, ii: fixed ? 0 : 1 / shape.inertia });
}

function separation(a, b) {
    let best = -Infinity;
    let edge = 0;
    for (let i = 0; i < a.v.length; i++) {
        const nx = a.n[i][0], ny = a.n[i][1];
        const vx = a.v[i][0], vy = a.v[i][1];
        let min = Infinity;
        for (const p of b.v) {
            const d = (p[0] - vx) * nx + (p[1] - vy) * ny;
            if (d < min) min = d;
        }
        if (min > best) { best = min; edge = i; }
        if (best > MARGIN) break;
    }
    return { best, edge };
}

// 線分を、nx*x + ny*y <= limit の側に切る
function clip(points, nx, ny, limit, id) {
    const out = [];
    const d0 = points[0].x * nx + points[0].y * ny - limit;
    const d1 = points[1].x * nx + points[1].y * ny - limit;
    if (d0 <= 0) out.push(points[0]);
    if (d1 <= 0) out.push(points[1]);
    if (d0 * d1 < 0) {
        const t = d0 / (d0 - d1);
        out.push({ x: points[0].x + t * (points[1].x - points[0].x), y: points[0].y + t * (points[1].y - points[0].y), id });
    }
    return out;
}

// 2つの凸の多角形の接点。normal は a から b へ
export function collide(a, b) {
    const sa = separation(a, b);
    if (sa.best > MARGIN) return null;
    const sb = separation(b, a);
    if (sb.best > MARGIN) return null;
    const flip = sb.best > sa.best + 0.1;
    const ref = flip ? b : a;
    const inc = flip ? a : b;
    const edge = flip ? sb.edge : sa.edge;
    const [nx, ny] = ref.n[edge];
    let other = 0;
    let low = Infinity;
    for (let i = 0; i < inc.n.length; i++) {
        const d = inc.n[i][0] * nx + inc.n[i][1] * ny;
        if (d < low) { low = d; other = i; }
    }
    const i2 = (other + 1) % inc.v.length;
    let points = [{ x: inc.v[other][0], y: inc.v[other][1], id: other }, { x: inc.v[i2][0], y: inc.v[i2][1], id: i2 }];
    const v1 = ref.v[edge];
    const v2 = ref.v[(edge + 1) % ref.v.length];
    const tx = -ny, ty = nx;   // 面に沿う向き（v1 → v2）
    points = clip(points, -tx, -ty, -(v1[0] * tx + v1[1] * ty), 16 + edge);
    if (points.length < 2) return null;
    points = clip(points, tx, ty, v2[0] * tx + v2[1] * ty, 32 + edge);
    if (points.length < 2) return null;
    const found = [];
    for (const p of points) {
        const sep = (p.x - v1[0]) * nx + (p.y - v1[1]) * ny;
        if (sep <= MARGIN) found.push({ x: p.x - nx * sep / 2, y: p.y - ny * sep / 2, sep, id: ((flip ? 16 : 0) + edge) * 64 + p.id });
    }
    if (!found.length) return null;
    return { nx: flip ? -nx : nx, ny: flip ? -ny : ny, points: found };
}

/**
 * 1刻み進める。ground は動かない物、bodies は積む物、cache は前の刻みの撃力（Map。始めは空）
 */
export function stepWorld(ground, bodies, cache) {
    for (const b of bodies) {
        b.vy -= GRAVITY * DT;
        b.vx *= 0.999;
        b.vy *= 0.999;
        b.w *= 0.995;
    }
    const contacts = [];
    for (let j = 0; j < bodies.length; j++) {
        const b = bodies[j];
        for (let i = -1; i < j; i++) {
            const a = i < 0 ? ground : bodies[i];
            if (i >= 0) {
                const dx = a.x - b.x, dy = a.y - b.y, reach = a.shape.radius + b.shape.radius + 1;
                if (dx * dx + dy * dy > reach * reach) continue;
            }
            for (let pa = 0; pa < a.world.length; pa++) {
                const A = a.world[pa];
                for (let pb = 0; pb < b.world.length; pb++) {
                    const B = b.world[pb];
                    if (A.maxX + MARGIN < B.minX || B.maxX + MARGIN < A.minX || A.maxY + MARGIN < B.minY || B.maxY + MARGIN < A.minY) continue;
                    const hit = collide(A, B);
                    if (!hit) continue;
                    // 鍵：組（i・j・多角形2つ）と接点の番号を1つの数にする
                    const pair = ((((i + 1) * 128 + j) * 8 + pa) * 8 + pb) * 2048;
                    for (const p of hit.points) contacts.push({ a, b, nx: hit.nx, ny: hit.ny, p, key: pair + p.id, rax: 0, ray: 0, rbx: 0, rby: 0, mn: 0, mt: 0, bias: 0, jn: 0, jt: 0 });
                }
            }
        }
    }
    const apply = (c, px, py) => {
        const { a, b } = c;
        a.vx -= px * a.im;
        a.vy -= py * a.im;
        a.w -= (c.rax * py - c.ray * px) * a.ii;
        b.vx += px * b.im;
        b.vy += py * b.im;
        b.w += (c.rbx * py - c.rby * px) * b.ii;
    };
    for (const c of contacts) {
        const { a, b, nx, ny, p } = c;
        c.rax = p.x - a.x; c.ray = p.y - a.y;
        c.rbx = p.x - b.x; c.rby = p.y - b.y;
        const rn1 = c.rax * ny - c.ray * nx, rn2 = c.rbx * ny - c.rby * nx;
        c.mn = 1 / (a.im + b.im + rn1 * rn1 * a.ii + rn2 * rn2 * b.ii);
        const tx = -ny, ty = nx;
        const rt1 = c.rax * ty - c.ray * tx, rt2 = c.rbx * ty - c.rby * tx;
        c.mt = 1 / (a.im + b.im + rt1 * rt1 * a.ii + rt2 * rt2 * b.ii);
        c.bias = BETA / DT * Math.max(0, -p.sep - SLOP);
        const old = cache.get(c.key);
        c.jn = old ? old.jn : 0;
        c.jt = old ? old.jt : 0;
    }
    for (const c of contacts) apply(c, c.jn * c.nx - c.jt * c.ny, c.jn * c.ny + c.jt * c.nx);
    for (let n = 0; n < ITERATIONS; n++) {
        for (const c of contacts) {
            // 接点での相対の速さ（b から見た a との差）
            const { a, b } = c;
            let vx = b.vx - b.w * c.rby - a.vx + a.w * c.ray;
            let vy = b.vy + b.w * c.rbx - a.vy - a.w * c.rax;
            const tx = -c.ny, ty = c.nx;
            const limit = FRICTION * c.jn;
            const jt = Math.max(-limit, Math.min(limit, c.jt - (vx * tx + vy * ty) * c.mt));
            apply(c, (jt - c.jt) * tx, (jt - c.jt) * ty);
            c.jt = jt;
            vx = b.vx - b.w * c.rby - a.vx + a.w * c.ray;
            vy = b.vy + b.w * c.rbx - a.vy - a.w * c.rax;
            const jn = Math.max(0, c.jn + (c.bias - (vx * c.nx + vy * c.ny)) * c.mn);
            apply(c, (jn - c.jn) * c.nx, (jn - c.jn) * c.ny);
            c.jn = jn;
        }
    }
    cache.clear();
    for (const c of contacts) cache.set(c.key, c);
    for (const b of bodies) {
        const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (speed > MAX_SPEED) {
            b.vx *= MAX_SPEED / speed;
            b.vy *= MAX_SPEED / speed;
        }
        b.w = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, b.w));
        b.x += b.vx * DT;
        b.y += b.vy * DT;
        const turn = b.w * DT;
        const c = b.c - b.s * turn;
        const s = b.s + b.c * turn;
        const len = Math.sqrt(c * c + s * s);
        b.c = c / len;
        b.s = s / len;
        place(b);
    }
}
