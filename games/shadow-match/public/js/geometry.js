/**
 * 形の変形と比べ方（DOM に触れない）
 * 形は、面積の中心を原点、面積を 1 にそろえてから、裏返し・回転する。同じかどうかは、点の格子の塗り方で比べる
 */

export const GRID = 52;
export const REACH = 1.45; // 面積 1 の形で、中心からいちばん遠い点の上限（超える変形は使わない）
const SPAN = REACH * 2; // 格子の1辺（どの向きに回しても入る長さ）

export const reachOf = (points) => Math.max(...normalize(points).map(([x, y]) => Math.hypot(x, y)));

export function normalize(points) {
    let area = 0;
    let cx = 0;
    let cy = 0;
    points.forEach(([x0, y0], i) => {
        const [x1, y1] = points[(i + 1) % points.length];
        const cross = x0 * y1 - x1 * y0;
        area += cross / 2;
        cx += (x0 + x1) * cross / 6;
        cy += (y0 + y1) * cross / 6;
    });
    cx /= area;
    cy /= area;
    const k = 1 / Math.sqrt(Math.abs(area));
    return points.map(([x, y]) => [(x - cx) * k, (y - cy) * k]);
}

export function transform(points, { flip = false, angle = 0 } = {}) {
    const rad = angle * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return normalize(points).map(([x, y]) => {
        const fx = flip ? -x : x;
        return [fx * cos - y * sin, fx * sin + y * cos];
    });
}

// 1つの頂点を、中心から遠ざける（factor > 1）か、近づける
export const bump = (points, vertex, factor) => {
    const base = normalize(points);
    return base.map(([x, y], i) => (i === vertex ? [x * factor, y * factor] : [x, y]));
};

const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

// 辺どうしが交わらない多角形か
export function isSimple(points) {
    const n = points.length;
    for (let i = 0; i < n; i++) {
        for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue;
            const [a, b, c, d] = [points[i], points[i + 1], points[j], points[(j + 1) % n]];
            if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return false;
        }
    }
    return true;
}

// 点の格子に塗る
export function raster(points) {
    const cells = new Uint8Array(GRID * GRID);
    const step = SPAN / GRID;
    for (let row = 0; row < GRID; row++) {
        const y = -SPAN / 2 + (row + 0.5) * step;
        const xs = [];
        for (let i = 0; i < points.length; i++) {
            const [x0, y0] = points[i];
            const [x1, y1] = points[(i + 1) % points.length];
            if ((y0 > y) !== (y1 > y)) xs.push(x0 + (y - y0) / (y1 - y0) * (x1 - x0));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const from = Math.max(0, Math.ceil((xs[k] + SPAN / 2) / step - 0.5));
            const to = Math.min(GRID - 1, Math.floor((xs[k + 1] + SPAN / 2) / step - 0.5));
            for (let c = from; c <= to; c++) cells[row * GRID + c] = 1;
        }
    }
    return cells;
}

// 塗り方の違いの割合（食い違うマス ÷ a のマス）
export function difference(a, b) {
    let diff = 0;
    let size = 0;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) diff++;
        size += a[i];
    }
    return diff / size;
}

// どの向きに回しても（裏返さずに）いちばん近いときの違い
export const ANGLE_STEP = 15;
export const rotationsOf = (points) => Array.from({ length: 360 / ANGLE_STEP }, (_, i) => raster(transform(points, { angle: i * ANGLE_STEP })));
export const nearest = (rotations, cells) => Math.min(...rotations.map(r => difference(r, cells)));
