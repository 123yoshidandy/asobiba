/**
 * コース（中心線の通過点と、道の幅の半分）。通過点をなめらかにつないで、等間隔の点の列にする
 * 使うのは四則と平方根だけ
 */

export const COURSE_IDS = ['pond', 'hill', 'pass'];

const DEFS = {
    pond: {
        name: '池まわり', half: 10,
        points: [[0, 0], [0, -80], [25, -125], [75, -140], [120, -110], [130, -50], [110, 10], [130, 70], [95, 120], [35, 115], [5, 70]]
    },
    hill: {
        name: 'くねくね丘', half: 9,
        points: [[0, 0], [0, -80], [40, -115], [30, -170], [75, -205], [150, -190], [165, -125], [110, -90], [100, -35], [160, 0], [160, 70], [100, 110], [40, 75], [5, 55]]
    },
    pass: {
        name: 'ヘアピン峠', half: 9,
        points: [[0, 0], [0, -90], [0, -160], [28, -188], [58, -160], [60, -70], [90, -45], [118, -72], [122, -160], [155, -195], [192, -165], [195, -60], [195, 40], [165, 80], [100, 85], [40, 80], [5, 50]]
    }
};

const SPACING = 3;

const catmull = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

function build(id) {
    const { name, half, points } = DEFS[id];
    const n = points.length;
    const dense = [];
    for (let i = 0; i < n; i++) {
        const [a, b, c, d] = [-1, 0, 1, 2].map(k => points[(i + k + n) % n]);
        for (let s = 0; s < 24; s++) dense.push([catmull(a[0], b[0], c[0], d[0], s / 24), catmull(a[1], b[1], c[1], d[1], s / 24)]);
    }
    const length = (p, q) => Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]));
    let total = 0;
    dense.forEach((p, i) => { total += length(p, dense[(i + 1) % dense.length]); });
    const count = Math.round(total / SPACING);
    const step = total / count;
    const line = [];
    let at = 0;
    let seen = 0;
    for (let i = 0; i < count; i++) {
        const want = i * step;
        let seg = length(dense[at], dense[(at + 1) % dense.length]);
        while (seen + seg < want) {
            seen += seg;
            at++;
            seg = length(dense[at], dense[(at + 1) % dense.length]);
        }
        const t = seg ? (want - seen) / seg : 0;
        const p = dense[at];
        const q = dense[(at + 1) % dense.length];
        line.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
    // 各点の進む向き（長さ1）
    const tangents = line.map((p, i) => {
        const q = line[(i + 1) % count];
        const d = length(p, q) || 1;
        return [(q[0] - p[0]) / d, (q[1] - p[1]) / d];
    });
    return { id, name, half, line, tangents, step, length: step * count };
}

const cache = new Map();
export function courseOf(id) {
    const key = COURSE_IDS.includes(id) ? id : COURSE_IDS[0];
    if (!cache.has(key)) cache.set(key, build(key));
    return cache.get(key);
}
export const courseName = (id) => DEFS[COURSE_IDS.includes(id) ? id : COURSE_IDS[0]].name;
