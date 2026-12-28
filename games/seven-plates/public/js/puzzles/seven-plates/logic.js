/**
 * タングラムの幾何（DOM に触れない。サーバーとテストも読む）
 *
 * 座標は、誤差が出ないように a + b√2（a・b は整数）で持つ。点は [ax, bx, ay, by]
 * 正方形にしたときの1辺は 8。板の角度は 45 度ずつ（r）、f は裏返し
 * 状態は { p: [[ax, bx, ay, by, r, f, on] × 7] }。(ax..by) は板の頂点0の位置、on は台に置いたか
 */

// 板の順は 大・大・中・小・小・正方形・平行四辺形
export const KINDS = ['L', 'L', 'M', 'S', 'S', 'Q', 'P'];
export const NAMES = ['大きい三角1', '大きい三角2', '中の三角', '小さい三角1', '小さい三角2', '正方形', '平行四辺形'];

// 向き r=0・表のときの頂点（どの値も偶数）
const BASE = {
    L: [[0, 0], [8, 0], [4, 4]],
    M: [[0, 0], [4, 0], [0, 4]],
    S: [[0, 0], [4, 0], [2, 2]],
    Q: [[0, 0], [2, 2], [0, 4], [-2, 2]],
    P: [[0, 0], [4, 0], [6, 2], [2, 2]]
};

// ---------- a + b√2 の計算（数は [a, b]） ----------

export const add = (x, y) => [x[0] + y[0], x[1] + y[1]];
export const sub = (x, y) => [x[0] - y[0], x[1] - y[1]];
export const mul = (x, y) => [x[0] * y[0] + 2 * x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
export function sign([a, b]) {
    if (b === 0) return Math.sign(a);
    if (a === 0) return Math.sign(b);
    if (Math.sign(a) === Math.sign(b)) return Math.sign(a);
    return a * a > 2 * b * b ? Math.sign(a) : Math.sign(b);
}
export const toNumber = ([a, b]) => a + b * Math.SQRT2;
const cmp = (x, y) => sign(sub(x, y));

const psub = (p, q) => [sub(p[0], q[0]), sub(p[1], q[1])];
const padd = (p, q) => [add(p[0], q[0]), add(p[1], q[1])];
const cross = (u, v) => sub(mul(u[0], v[1]), mul(u[1], v[0]));
const dot = (u, v) => add(mul(u[0], v[0]), mul(u[1], v[1]));
const samePoint = (p, q) => cmp(p[0], q[0]) === 0 && cmp(p[1], q[1]) === 0;

// 板の形（頂点0を原点にした、各頂点。点は [[a,b],[a,b]]）
const shapeCache = new Map();
export function shape(kind, r, f) {
    const key = `${kind}${r}${f}`;
    let found = shapeCache.get(key);
    if (found) return found;
    let pts = BASE[kind].map(([x, y]) => [f ? -x : x, y]);
    // 45 度：(x−y, x+y)・√2/2。x と y は偶数なので、整数の √2 倍になる
    pts = pts.map(([x, y]) => (r % 2 ? [[0, (x - y) / 2], [0, (x + y) / 2]] : [[x, 0], [y, 0]]));
    for (let i = 0; i < Math.floor(r / 2); i++) pts = pts.map(([x, y]) => [[-y[0], -y[1]], x]);
    found = pts.map(p => [[p[0][0] + 0, p[0][1] + 0], [p[1][0] + 0, p[1][1] + 0]]);
    shapeCache.set(key, found);
    return found;
}

// 置いた板の頂点
export function polygon(kind, [ax, bx, ay, by, r, f]) {
    return shape(kind, r, f).map(([x, y]) => [[x[0] + ax, x[1] + bx], [y[0] + ay, y[1] + by]]);
}
export const floatPoints = (poly) => poly.map(([x, y]) => [toNumber(x), toNumber(y)]);

// 板の重心（画面の計算用の小数）
export function centroid(kind, r, f) {
    const pts = floatPoints(shape(kind, r, f));
    return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
}

// ---------- 重なりと、はみ出し ----------

const edgesOf = (poly) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]]);
const range = (points, axis) => {
    let min = null;
    let max = null;
    for (const p of points) {
        const v = dot(p, axis);
        if (min === null || cmp(v, min) < 0) min = v;
        if (max === null || cmp(v, max) > 0) max = v;
    }
    return [min, max];
};
const normal = ([p, q]) => { const d = psub(q, p); return [[-d[1][0], -d[1][1]], d[0]]; };

// 凸な図形どうし（線分でもよい）の内側が重なるか。触れるだけなら重ならない
function interiorsMeet(a, b, axes) {
    return axes.every((axis) => {
        const [a0, a1] = range(a, axis);
        const [b0, b1] = range(b, axis);
        return cmp(a1, b0) > 0 && cmp(b1, a0) > 0;
    });
}
export const overlaps = (a, b) => interiorsMeet(a, b, [...edgesOf(a), ...edgesOf(b)].map(normal));

// 線分 seg が、凸な poly の内側を通るか
function cuts(seg, poly) {
    const n = normal(seg);
    const at = dot(seg[0], n);
    const [lo, hi] = range(poly, n);
    if (cmp(hi, at) <= 0 || cmp(lo, at) >= 0) return false;
    return interiorsMeet(seg, poly, edgesOf(poly).map(normal));
}

// 凸な poly が、影（loops。外の輪と穴）の中にすっぽり入るか
export function inside(poly, loops) {
    const lines = loops.flatMap(edgesOf);
    if (lines.some(seg => cuts(seg, poly))) return false;
    // 境目が中を通らないので、重心が中なら全体が中。重心は頂点の数で割らず、影の側を頂点の数倍して比べる
    const k = [poly.length, 0];
    const c = poly.reduce(padd, [[0, 0], [0, 0]]);
    let odd = false;
    for (const [p0, q0] of lines) {
        const p = [mul(p0[0], k), mul(p0[1], k)];
        const q = [mul(q0[0], k), mul(q0[1], k)];
        const above = cmp(p[1], c[1]) > 0;
        if (above === (cmp(q[1], c[1]) > 0)) continue;
        // 交点が重心の右にあるか
        const side = sign(cross(psub(q, p), psub(c, p)));
        const down = cmp(q[1], p[1]) > 0;
        if (down ? side > 0 : side < 0) odd = !odd;
    }
    return odd;
}

// ---------- 影の輪郭 ----------

// 点 m が線分 pq の内側（端を除く）にあるか
const between = (m, p, q) => sign(cross(psub(q, p), psub(m, p))) === 0 && sign(dot(psub(m, p), psub(q, p))) > 0 && sign(dot(psub(m, q), psub(p, q))) > 0;

// 重ならない多角形の集まりの外周（輪の配列）。同じ向きにそろえ、打ち消し合う辺を消す
export function outline(polys) {
    const oriented = polys.map(poly => (sign(cross(psub(poly[1], poly[0]), psub(poly[2], poly[0]))) > 0 ? poly : [...poly].reverse()));
    const vertices = oriented.flat();
    const segs = [];
    for (const [p, q] of oriented.flatMap(edgesOf)) {
        const dir = psub(q, p);
        const cuts_ = vertices.filter(m => between(m, p, q)).sort((a, b) => cmp(dot(psub(a, p), dir), dot(psub(b, p), dir)));
        let from = p;
        for (const m of [...cuts_, q]) {
            if (samePoint(from, m)) continue;
            const back = segs.findIndex(([a, b]) => samePoint(a, m) && samePoint(b, from));
            if (back >= 0) segs.splice(back, 1);
            else segs.push([from, m]);
            from = m;
        }
    }
    const loops = [];
    while (segs.length) {
        const loop = segs.shift();
        const points = [loop[0]];
        let end = loop[1];
        while (!samePoint(end, points[0])) {
            points.push(end);
            const i = segs.findIndex(([a]) => samePoint(a, end));
            if (i < 0) break;
            end = segs.splice(i, 1)[0][1];
        }
        // まっすぐ続く点は消す
        loops.push(points.filter((m, i) => !between(m, points[(i + points.length - 1) % points.length], points[(i + 1) % points.length])));
    }
    return loops;
}

export const packPoint = ([x, y]) => [x[0], x[1], y[0], y[1]];
export const unpackPoint = ([ax, bx, ay, by]) => [[ax, bx], [ay, by]];
export const unpackLoops = (loops) => loops.map(loop => loop.map(unpackPoint));

// ---------- 状態 ----------

const LIMIT = 1000;
const isCoord = (v) => Number.isInteger(v) && Math.abs(v) <= LIMIT;
const validPiece = (p) => Array.isArray(p) && p.length === 7 && p.slice(0, 4).every(isCoord)
    && Number.isInteger(p[4]) && p[4] >= 0 && p[4] < 8 && (p[5] === 0 || p[5] === 1) && (p[6] === 0 || p[6] === 1);
export const validState = (state) => Array.isArray(state?.p) && state.p.length === KINDS.length && state.p.every(validPiece);
export const validPuzzle = (puzzle) => Array.isArray(puzzle?.loops) && puzzle.loops.length > 0
    && puzzle.loops.every(loop => Array.isArray(loop) && loop.length >= 3 && loop.every(p => Array.isArray(p) && p.length === 4 && p.every(isCoord)));

// 台の上の板の、ほかの板と重なっている番号
export function overlapping(state) {
    const placed = state.p.map((p, i) => (p[6] ? polygon(KINDS[i], p) : null));
    const bad = new Set();
    for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
            if (placed[i] && placed[j] && overlaps(placed[i], placed[j])) { bad.add(i); bad.add(j); }
        }
    }
    return [...bad].sort((a, b) => a - b);
}

/**
 * すき間なく・重なりなく埋まったか
 * 7枚の面積の和は影の面積と同じなので、全部が影の中にあって重ならなければ、すき間はない
 */
export function solved(puzzle, state) {
    if (!state.p.every(p => p[6] === 1)) return false;
    const loops = unpackLoops(puzzle.loops);
    if (!state.p.every((p, i) => inside(polygon(KINDS[i], p), loops))) return false;
    return overlapping(state).length === 0;
}

// 頂点の集まりが同じか（同じ形の板は入れ替えてよい。回して同じになる向きもまとめる）
export const shapeKey = (kind, piece) => `${kind}:${polygon(kind, piece).map(p => packPoint(p).join(',')).sort().join(' ')}`;

// ---------- 吸いつき ----------

const round = Math.round;

/**
 * 板 k を、頂点0が at（小数の [x, y]）の近くに置くときの、正確な位置 [ax, bx, ay, by]
 * 近く（tol 以内）に角や辺があれば吸いつく。影の中で、ほかの板と重ならない吸いつき先を先に選ぶ
 */
export function snap(puzzle, state, k, at, r, f, tol) {
    const kind = KINDS[k];
    const verts = shape(kind, r, f);
    const loops = unpackLoops(puzzle.loops);
    const others = state.p.map((p, i) => (i !== k && p[6] ? polygon(KINDS[i], p) : null)).filter(Boolean);
    const shapes = [...loops, ...others];
    const at0 = (v) => [at[0] + toNumber(v[0]), at[1] + toNumber(v[1])];
    const found = [];
    const offer = (anchor, rank) => {
        const d = Math.hypot(toNumber(anchor[0]) - at[0], toNumber(anchor[1]) - at[1]);
        if (d <= tol) found.push({ anchor, d: d + rank * tol });
    };
    // 角と角
    for (const t of shapes.flat()) {
        for (const v of verts) offer(psub(t, v), 0);
    }
    // 角と辺
    for (const [p, q] of shapes.flatMap(edgesOf)) {
        const dx = sign(sub(q[0], p[0]));
        const dy = sign(sub(q[1], p[1]));
        const a = floatPoints([p])[0];
        const b = floatPoints([q])[0];
        for (const v of verts) {
            const [x, y] = at0(v);
            const length = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
            const t = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / length;
            if (t < 0 || t > 1) continue;
            const fx = a[0] + (b[0] - a[0]) * t;
            const fy = a[1] + (b[1] - a[1]) * t;
            let on;
            if (dy === 0) on = [[round(fx), 0], p[1]];
            else if (dx === 0) on = [p[0], [round(fy), 0]];
            else {
                // 斜めの辺：y = y0 ± (x − x0)
                const x1 = [round(fx), 0];
                const step = sub(x1, p[0]);
                on = [x1, dx === dy ? add(p[1], step) : sub(p[1], step)];
            }
            offer(psub(on, v), 1);
        }
    }
    found.sort((a, b) => a.d - b.d);
    // 近い順に、影の中で重ならないものを探す（なければいちばん近いもの）
    const fits = found.slice(0, 40).find(({ anchor }) => {
        const poly = verts.map(v => padd(v, anchor));
        return inside(poly, loops) && !others.some(o => overlaps(poly, o));
    });
    const best = fits ?? found[0];
    if (best) return packPoint(best.anchor);
    return [round(at[0]), 0, round(at[1]), 0];
}
