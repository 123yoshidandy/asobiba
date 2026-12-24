/**
 * 塔の形と、倒れるかの計算（DOM に依存しない。すべて決定的）
 * 長さの単位：積み木の幅 100・長さ 300。段ごとに向きが変わる
 *   偶数の段は奥行き（y）の向きに寝かせて左右（x）に3本、奇数の段は左右（x）の向きで前後（y）に3本
 * 段は { b: [積み木か null ×3], sx, sy }。積み木は { off（並びの向きのずれ）, grip（固さ 0〜2） }
 */

export const WIDTH = 100;
export const HALF_LENGTH = 150;
export const SPEEDS = [1, 2, 3, 4, 5];
export const PLACE_SWAY = 4;

export const countOf = (layer) => layer.b.reduce((n, block) => n + (block ? 1 : 0), 0);

export const cloneTower = (tower) => tower.map(l => ({ b: l.b.slice(), sx: l.sx, sy: l.sy }));

// 段の支える範囲 [x0, x1, y0, y1]
function hull(tower, k, skipSlot) {
    const layer = tower[k];
    let lo = Infinity;
    let hi = -Infinity;
    for (let s = 0; s < 3; s++) {
        const block = layer.b[s];
        if (!block || s === skipSlot) continue;
        const c = (s - 1) * WIDTH + block.off;
        lo = Math.min(lo, c - WIDTH / 2);
        hi = Math.max(hi, c + WIDTH / 2);
    }
    return k % 2 === 0
        ? [layer.sx + lo, layer.sx + hi, layer.sy - HALF_LENGTH, layer.sy + HALF_LENGTH]
        : [layer.sx - HALF_LENGTH, layer.sx + HALF_LENGTH, layer.sy + lo, layer.sy + hi];
}

/**
 * 塔の余裕（いちばん危ない段で、上に載る重さの中心が支えの端からどれだけ内側か）。負なら倒れる
 * pull: { layer, slot } の積み木を抜き、その上の段を (dx, dy) ずらしたものとして計算する（塔は変えない）
 * sway: ゆれ。抜いた段とそれより下の支えの余裕から引く
 */
export function margin(tower, { layer: p = -1, slot = -1, dx = 0, dy = 0, sway = 0, swayTo = p } = {}) {
    let n = 0;
    let mx = 0;
    let my = 0;
    let worst = HALF_LENGTH;
    for (let k = tower.length - 2; k >= 0; k--) {
        const above = tower[k + 1];
        const ox = above.sx + (k + 1 > p && p >= 0 ? dx : 0);
        const oy = above.sy + (k + 1 > p && p >= 0 ? dy : 0);
        for (let s = 0; s < 3; s++) {
            const block = above.b[s];
            if (!block || (k + 1 === p && s === slot)) continue;
            const c = (s - 1) * WIDTH + block.off;
            mx += ox + ((k + 1) % 2 === 0 ? c : 0);
            my += oy + ((k + 1) % 2 === 0 ? 0 : c);
            n++;
        }
        const h = hull(tower, k, k === p ? slot : -1);
        const x = mx / n - (k > p && p >= 0 ? dx : 0);
        const y = my / n - (k > p && p >= 0 ? dy : 0);
        const m = Math.min(x - h[0], h[1] - x, y - h[2], h[3] - y) - (k <= swayTo ? sway : 0);
        if (m < worst) worst = m;
    }
    return worst;
}

// 抜くと起きること：固い積み木をゆっくり引くほど上の段がずれ（drag）、速く引くほど大きくゆれる（sway）
export const dragOf = (grip, speed, factor = 1) => Math.round(grip * (6 - speed) * 3 * factor);
export const swayOf = (grip, speed, factor = 1) => Math.round((speed * speed + grip * speed) * factor);

// 上の段がずれる向き（偶数の段は y、奇数の段は x に引き抜く）
export const shiftOf = (layer, dir, drag) => (layer % 2 === 0 ? { dx: 0, dy: dir * drag } : { dx: dir * drag, dy: 0 });

// いちばん上の、3本そろった段
export const topFull = (tower) => (countOf(tower[tower.length - 1]) === 3 ? tower.length - 1 : tower.length - 2);

// 抜ける積み木：3本そろった段より下で、2本以上残っている段
export function pullable(tower) {
    const list = [];
    for (let k = 0; k < topFull(tower); k++) {
        if (countOf(tower[k]) < 2) continue;
        for (let s = 0; s < 3; s++) if (tower[k].b[s]) list.push({ layer: k, slot: s });
    }
    return list;
}

// 上に積めるところ（新しい段になるときは3か所とも）
export function freeSlots(tower) {
    const top = tower[tower.length - 1];
    if (countOf(top) === 3) return [0, 1, 2];
    return [0, 1, 2].filter(s => !top.b[s]);
}

// 抜いた塔を作る（元は変えない）
export function withPull(tower, { layer, slot, dx = 0, dy = 0 }) {
    const next = cloneTower(tower);
    next[layer].b[slot] = null;
    for (let k = layer + 1; k < next.length; k++) {
        next[k].sx += dx;
        next[k].sy += dy;
    }
    return next;
}

export function withPlace(tower, slot, block) {
    const next = cloneTower(tower);
    const top = next[next.length - 1];
    if (countOf(top) === 3) next.push({ b: [null, null, null], sx: top.sx, sy: top.sy });
    next[next.length - 1].b[slot] = block;
    return next;
}
