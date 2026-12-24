/**
 * 面（道の形）。DOM に触れない
 * 盤は 8 列 × 11 行。points は道が曲がるマスの並び（縦か横にまっすぐつなぐ）。最初と最後は盤の外
 */

export const COLS = 8;
export const ROWS = 11;

export const MAPS = [
    { id: 'wind', name: 'くねくね道', points: [[-1, 1], [6, 1], [6, 4], [1, 4], [1, 7], [6, 7], [6, 9], [8, 9]] },
    { id: 'cross', name: 'まじわる道', points: [[1, -1], [1, 9], [6, 9], [6, 2], [3, 2], [3, 6], [-1, 6]] },
    { id: 'fork', name: 'たて三本', points: [[1, -1], [1, 9], [4, 9], [4, 1], [6, 1], [6, 11]] },
    { id: 'short', name: 'ちかみち', points: [[-1, 8], [2, 8], [2, 3], [5, 3], [5, 7], [8, 7]] },
    { id: 'round', name: 'おおまわり', points: [[0, -1], [0, 9], [7, 9], [7, 1], [3, 1], [3, 6], [5, 6], [5, 11]] }
];

export const mapById = (id) => MAPS.find((map) => map.id === id) ?? MAPS[0];

const cache = new Map();

// 道の形を、区間の並び・全長・道のマスにする
export function pathOf(id) {
    const map = mapById(id);
    let path = cache.get(map.id);
    if (path) return path;
    const segments = [];
    const cells = new Set();
    let length = 0;
    for (let i = 1; i < map.points.length; i++) {
        const [x1, y1] = map.points[i - 1];
        const [x2, y2] = map.points[i];
        const size = Math.abs(x2 - x1) + Math.abs(y2 - y1);
        const dx = Math.sign(x2 - x1);
        const dy = Math.sign(y2 - y1);
        segments.push({ x: x1, y: y1, dx, dy, from: length, size });
        for (let step = 0; step <= size; step++) {
            const x = x1 + dx * step;
            const y = y1 + dy * step;
            if (x >= 0 && x < COLS && y >= 0 && y < ROWS) cells.add(y * COLS + x);
        }
        length += size;
    }
    path = { segments, length, cells };
    cache.set(map.id, path);
    return path;
}

export const inBoard = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < COLS && y >= 0 && y < ROWS;

export const isRoad = (id, x, y) => pathOf(id).cells.has(y * COLS + x);

// 道のりが d の所（マスの中心の座標。マス (0,0) の中心が (0.5, 0.5)）
export function pointAt(id, d) {
    const { segments } = pathOf(id);
    let seg = segments[0];
    for (const s of segments) {
        if (s.from > d) break;
        seg = s;
    }
    const along = Math.min(Math.max(0, d - seg.from), seg.size);
    return { x: seg.x + seg.dx * along + 0.5, y: seg.y + seg.dy * along + 0.5, dx: seg.dx, dy: seg.dy };
}
