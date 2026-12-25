/** 六角の盤（一辺4・37マス）と、日の当たり方 */
export const RADIUS = 3;
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];   // 右から反時計回り
export const CELLS = [];
for (let r = -RADIUS; r <= RADIUS; r++) {
    for (let q = -RADIUS; q <= RADIUS; q++) if (Math.abs(q + r) <= RADIUS) CELLS.push([q, r]);
}
const INDEX = new Map(CELLS.map(([q, r], i) => [`${q},${r}`, i]));
export const cellAt = (q, r) => INDEX.get(`${q},${r}`) ?? -1;

export const ringOf = (i) => {
    const [q, r] = CELLS[i];
    return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
};
export const leafOf = (i) => 4 - ringOf(i);       // 土の良さ（まん中が4、外周が1）
export const distance = (a, b) => {
    const dq = CELLS[a][0] - CELLS[b][0];
    const dr = CELLS[a][1] - CELLS[b][1];
    return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
};

// 日の位置（0〜5）のとき、影が伸びる向き
export const shadowDir = (sun) => DIRS[sun % 6];

// trees[i] = null か { seat, size }（size: 0 種・1 小・2 中・3 大）。影に入る木のマスの集まり
export function shaded(trees, sun) {
    const [dq, dr] = shadowDir(sun);
    const out = new Set();
    trees.forEach((tree, i) => {
        if (!tree || !tree.size) return;
        const [q, r] = CELLS[i];
        for (let k = 1; k <= tree.size; k++) {
            const c = cellAt(q + dq * k, r + dr * k);
            // 自分より高い木には、影は落ちない
            if (c >= 0 && trees[c] && trees[c].size <= tree.size) out.add(c);
        }
    });
    return out;
}

// 席ごとに、この日の位置で受ける光
export function incomeOf(trees, sun, count) {
    const dark = shaded(trees, sun);
    const light = Array(count).fill(0);
    trees.forEach((tree, i) => {
        if (tree && !dark.has(i)) light[tree.seat] += tree.size;
    });
    return light;
}
