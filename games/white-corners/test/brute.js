// 生成や理屈を使わない総当たり。点のまわりは座標から白黒を調べ、できた盤は白のかたまりごとに長方形かを面積で確かめる

// マスの中の点 (fx, fy) が黒いか。v は三角の向き（黒い角が 1 左上・2 右上・3 右下・4 左下）
const black = (v, fx, fy) => [false, fx + fy < 1, fx > fy, fx + fy > 1, fx < fy][v === 5 ? 0 : v];

export function isRectangles(puzzle, values) {
    const { width, height, cells } = puzzle;
    // 1マスを対角線で4つ（上・右・下・左）に分けた三角を、白いものどうしでつなぐ
    const centers = [[0.5, 1 / 6], [5 / 6, 0.5], [0.5, 5 / 6], [1 / 6, 0.5]];
    const corners = [[[0, 0], [1, 0]], [[1, 0], [1, 1]], [[1, 1], [0, 1]], [[0, 1], [0, 0]]];
    const white = (x, y, q) => x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] === -2 && !black(values[y * width + x], ...centers[q]);
    const seen = new Set();
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            for (let q = 0; q < 4; q++) {
                if (!white(x, y, q) || seen.has(`${x},${y},${q}`)) continue;
                const queue = [[x, y, q]];
                seen.add(`${x},${y},${q}`);
                for (const [cx, cy, cq] of queue) {
                    const across = [[cx, cy - 1, 2], [cx + 1, cy, 3], [cx, cy + 1, 0], [cx - 1, cy, 1]][cq];
                    for (const next of [[cx, cy, (cq + 1) % 4], [cx, cy, (cq + 3) % 4], across]) {
                        const key = next.join(',');
                        if (!white(...next) || seen.has(key)) continue;
                        seen.add(key);
                        queue.push(next);
                    }
                }
                const points = queue.flatMap(([cx, cy, cq]) => [...corners[cq], [0.5, 0.5]].map(([px, py]) => [cx + px, cy + py]));
                const span = (f) => Math.max(...points.map(f)) - Math.min(...points.map(f));
                const area = queue.length / 4;
                const straight = span(p => p[0]) * span(p => p[1]);
                const slanted = span(p => p[0] + p[1]) * span(p => p[0] - p[1]) / 2;
                if (Math.abs(area - straight) > 1e-9 && Math.abs(area - slanted) > 1e-9) return false;
            }
        }
    }
    return true;
}

export function bruteCount(puzzle, limit = 2) {
    const { width, height, cells } = puzzle;
    const values = cells.map(n => (n === -2 ? -1 : 0));
    const directions = Array.from({ length: 8 }, (_, i) => [Math.cos((i + 0.5) * Math.PI / 4) * 0.2, Math.sin((i + 0.5) * Math.PI / 4) * 0.2]);
    // 点のまわりが決まっていれば、白の続きが 90度・180度・360度だけかを見る
    const corner = (px, py) => {
        const ring = [];
        for (const [dx, dy] of directions) {
            const x = Math.floor(px + dx);
            const y = Math.floor(py + dy);
            if (x < 0 || y < 0 || x >= width || y >= height || cells[y * width + x] !== -2) { ring.push(false); continue; }
            const v = values[y * width + x];
            if (v < 0) return true;
            ring.push(!black(v, px + dx - x, py + dy - y));
        }
        const start = ring.indexOf(false);
        if (start < 0) return true;
        let run = 0;
        for (let i = 1; i <= 8; i++) {
            if (ring[(start + i) % 8]) run++;
            else {
                if (run && run !== 2 && run !== 4) return false;
                run = 0;
            }
        }
        return true;
    };
    const near = (c) => [c % width ? c - 1 : -1, c % width < width - 1 ? c + 1 : -1, c - width, c + width].filter(d => d >= 0 && d < cells.length);
    const numberOk = (c) => {
        if (cells[c] < 0) return true;
        const have = near(c).filter(d => values[d] > 0).length;
        const open = near(c).filter(d => values[d] < 0).length;
        return have <= cells[c] && have + open >= cells[c];
    };
    let count = 0;
    const search = (c) => {
        if (count >= limit) return;
        while (c < cells.length && cells[c] !== -2) c++;
        if (c === cells.length) {
            if (cells.every((_, i) => numberOk(i)) && isRectangles(puzzle, values)) count++;
            return;
        }
        const x = c % width;
        const y = Math.floor(c / width);
        for (let v = 0; v <= 4; v++) {
            values[c] = v;
            if (near(c).every(numberOk) && corner(x, y) && corner(x + 1, y) && corner(x, y + 1) && corner(x + 1, y + 1)) search(c + 1);
        }
        values[c] = -1;
    };
    if (cells.every((_, i) => numberOk(i))) search(0);
    return count;
}
