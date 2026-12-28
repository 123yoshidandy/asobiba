/**
 * ブリジットの盤と、つながりの判定（DOM に依存しない）
 *
 * (0..2n) の格子。赤の点は (奇数, 偶数)、青の点は (偶数, 奇数)。橋を架ける場所は x+y が偶数の交点で、
 * 1つの交点には、赤の橋（縦か横）か青の橋（その直角）のどちらか1本だけ架かる（交われない）
 * 赤は上の辺（y=0）と下の辺（y=2n）、青は左の辺（x=0）と右の辺（x=2n）をつなぐ。色は 0 赤・1 青
 */
export const SIZES = [5, 6, 7];
export const normalizeSize = (n) => (SIZES.includes(Number(n)) ? Number(n) : 6);

const boards = new Map();

export function board(size) {
    const n = normalizeSize(size);
    if (boards.has(n)) return boards.get(n);
    const span = 2 * n;
    const points = [];
    for (let y = 1; y < span; y++) {
        for (let x = 1; x < span; x++) {
            if ((x + y) % 2) continue;
            const odd = x % 2 === 1;
            // 端の辺どうしをつなぐだけの橋は意味がないので、場所にしない
            if (!odd && (x < 2 || x > span - 2 || y < 2 || y > span - 2)) continue;
            const vertical = [[x, y - 1], [x, y + 1]];
            const horizontal = [[x - 1, y], [x + 1, y]];
            points.push({ x, y, ends: odd ? [vertical, horizontal] : [horizontal, vertical] });
        }
    }
    const dots = [0, 1].map(color => {
        const list = [];
        for (let y = color; y <= span - color; y += 2) {
            for (let x = 1 - color; x <= span - (1 - color); x += 2) list.push([x, y]);
        }
        return list;
    });
    // 色ごとに、点の番号と、橋の両端
    const links = [0, 1].map(color => {
        const index = new Map(dots[color].map(([x, y], i) => [`${x},${y}`, i]));
        return points.map(p => p.ends[color].map(([x, y]) => index.get(`${x},${y}`)));
    });
    const sides = [0, 1].map(color => [0, span].map(edge => dots[color].flatMap((d, i) => (d[color === 0 ? 1 : 0] === edge ? [i] : []))));
    const made = { n, span, points, dots, links, sides };
    boards.set(n, made);
    return made;
}

// owner[i]: 交点 i の橋の色（null は空き）。color が向かい合う辺をつないでいれば、通る点の番号の列。なければ null
export function winPath(owner, color, size) {
    const b = board(size);
    const near = b.dots[color].map(() => []);
    owner.forEach((c, i) => {
        if (c !== color) return;
        const [a, z] = b.links[color][i];
        near[a].push(z);
        near[z].push(a);
    });
    const [start, goal] = b.sides[color];
    const from = new Map(start.map(d => [d, -1]));
    const queue = [...start];
    for (let head = 0; head < queue.length; head++) {
        const d = queue[head];
        if (goal.includes(d)) {
            const path = [];
            for (let at = d; at !== -1; at = from.get(at)) path.push(at);
            return path.reverse();
        }
        for (const next of near[d]) {
            if (from.has(next)) continue;
            from.set(next, d);
            queue.push(next);
        }
    }
    return null;
}

// あと何本の橋でつながるか（自分の橋は 0、空きは 1、相手の橋は通れない）
export function distance(owner, color, size) {
    const b = board(size);
    const near = b.dots[color].map(() => []);
    owner.forEach((c, i) => {
        if (c !== null && c !== color) return;
        const [a, z] = b.links[color][i];
        const cost = c === null ? 1 : 0;
        near[a].push([z, cost]);
        near[z].push([a, cost]);
    });
    const [start, goal] = b.sides[color];
    const dist = b.dots[color].map(() => Infinity);
    const queue = [];
    start.forEach(d => { dist[d] = 0; queue.push(d); });
    while (queue.length) {
        const d = queue.shift();
        for (const [next, cost] of near[d]) {
            if (dist[d] + cost >= dist[next]) continue;
            dist[next] = dist[d] + cost;
            if (cost) queue.push(next);
            else queue.unshift(next);
        }
    }
    return Math.min(...goal.map(d => dist[d]), 99);
}

// 辺から辺への「通りにくさ」（抵抗）。道が多いほど小さい。つながっていれば 0
export function resistance(owner, color, size) {
    const b = board(size);
    const count = b.dots[color].length;
    // 自分の橋でつながる点は、1つにまとめる。0 と 1 は両側の辺
    const parent = Array.from({ length: count + 2 }, (_, i) => i);
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const join = (a, z) => { parent[find(a)] = find(z); };
    b.sides[color].forEach((side, k) => side.forEach(d => join(d + 2, k)));
    owner.forEach((c, i) => {
        if (c === color) join(b.links[color][i][0] + 2, b.links[color][i][1] + 2);
    });
    const source = find(0);
    const sink = find(1);
    if (source === sink) return 0;
    const ids = new Map();
    for (let i = 0; i < count + 2; i++) {
        const root = find(i);
        if (root !== sink && !ids.has(root)) ids.set(root, ids.size);
    }
    const size2 = ids.size;
    const m = Array.from({ length: size2 }, (_, i) => Array.from({ length: size2 + 1 }, (_, j) => (i === j ? 1e-9 : 0)));
    owner.forEach((c, i) => {
        if (c !== null) return;
        const a = find(b.links[color][i][0] + 2);
        const z = find(b.links[color][i][1] + 2);
        if (a === z) return;
        for (const [p, q] of [[a, z], [z, a]]) {
            if (p === sink) continue;
            const row = m[ids.get(p)];
            row[ids.get(p)] += 1;
            if (q !== sink) row[ids.get(q)] -= 1;
        }
    });
    const s = ids.get(source);
    m[s][size2] = 1;
    for (let col = 0; col < size2; col++) {
        for (let r = col + 1; r < size2; r++) {
            const f = m[r][col] / m[col][col];
            if (!f) continue;
            for (let k = col; k <= size2; k++) m[r][k] -= f * m[col][k];
        }
    }
    const v = new Array(size2).fill(0);
    for (let r = size2 - 1; r >= 0; r--) {
        let sum = m[r][size2];
        for (let k = r + 1; k < size2; k++) sum -= m[r][k] * v[k];
        v[r] = sum / m[r][r];
    }
    return Math.min(v[s], 1e9);
}
