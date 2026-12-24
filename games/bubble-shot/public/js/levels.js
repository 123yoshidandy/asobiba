/**
 * 面の作り方（DOM に触れない）。面の番号から、玉の並びとシードを作る
 *
 * 撃つ玉は「盤に残っている色」からだけ出るので、色が余って消せなくなることはない。
 * さらに、どの面も、簡単な自動の打ち手（scripts/solver.mjs）が消し切れる配り（VARIANTS の番号）を選んである。
 * 打ち手と同じ順に撃てば、同じ玉が出て、必ず消し切れる（test/levels.test.js で確かめる）
 */

import { createRandom, hashSeed } from './random.js';

export const LEVEL_COUNT = 60;

// 面ごとの、消し切れると確かめた配りの番号（0 から。scripts/pick-levels.mjs が作る）
export const VARIANTS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export function levelParams(level) {
    return {
        colors: level <= 4 ? 3 : level <= 16 ? 4 : level <= 36 ? 5 : 6,
        rows: Math.min(9, 4 + Math.floor((level + 3) / 9)),
        every: level <= 10 ? 8 : level <= 30 ? 7 : 6,
        shape: (level - 1) % 5
    };
}

// 形：そのマスに玉を置くか（r 段目、c 列目、その段の幅 w、全体の段の数）
const SHAPES = [
    () => true,                                                              // 全面
    (r, c, w) => !(r % 3 === 1 && (c === 2 || c === w - 3)),                  // 穴
    (r, c, w, rows) => Math.abs(c - (w - 1) / 2) <= (rows - r) * 0.9 + 0.5,   // 逆さの山
    (r, c) => r === 0 || c % 4 !== 3,                                         // 柱
    (r, c, w, rows) => r === 0 || Math.abs(c - (w - 1) / 2) <= Math.min(r + 1, rows - r) * 1.4 // ひし形
];

export function buildLevel(level, variant = VARIANTS[level - 1] ?? 0) {
    const { colors, rows: count, shape } = levelParams(level);
    const seed = hashSeed(`bubble-shot:${level}:${variant}`);
    const random = createRandom(seed);
    const rows = [];
    for (let r = 0; r < count; r++) {
        const width = r % 2 ? 10 : 11;
        const row = [];
        for (let c = 0; c < width; c++) {
            if (!SHAPES[shape](r, c, width, count)) {
                row.push(-1);
                continue;
            }
            const near = [row[c - 1], rows[r - 1]?.[c], rows[r - 1]?.[r % 2 ? c + 1 : c - 1]].filter(v => v >= 0);
            let color = near.length && random() < 0.5 ? near[Math.floor(random() * near.length)] : Math.floor(random() * colors);
            // 天井の段は、同じ色を3つ続けない（1発で全部落ちないように）
            if (r === 0 && c >= 2 && row[c - 1] === color && row[c - 2] === color) color = (color + 1) % colors;
            row.push(color);
        }
        rows.push(row);
    }
    return { rows: connected(rows), seed };
}

// 天井につながらない玉は置かない
function connected(rows) {
    const keep = new Set();
    const list = [];
    rows[0].forEach((color, c) => { if (color >= 0) { keep.add(`0,${c}`); list.push([0, c]); } });
    for (let i = 0; i < list.length; i++) {
        const [r, c] = list[i];
        const shift = r % 2;
        for (const [nr, nc] of [[r, c - 1], [r, c + 1], [r - 1, c - 1 + shift], [r - 1, c + shift], [r + 1, c - 1 + shift], [r + 1, c + shift]]) {
            if (!(rows[nr]?.[nc] >= 0) || keep.has(`${nr},${nc}`)) continue;
            keep.add(`${nr},${nc}`);
            list.push([nr, nc]);
        }
    }
    return rows.map((row, r) => row.map((color, c) => (keep.has(`${r},${c}`) ? color : -1)));
}
