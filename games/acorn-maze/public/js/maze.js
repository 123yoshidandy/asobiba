/**
 * 生け垣の迷路を、シードから作る（DOM に触れない）
 * 奇数の列と行を部屋にして掘り、行き止まりをなくす（追っ手から逃げ道があるように）
 */

import { nextRandom } from './random.js';

export const COLS = 13;
export const ROWS = 15;
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];     // 上・右・下・左

export const isOpen = (grid, x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS && grid[y][x] === '.';

export function buildMaze(seed) {
    let rng = seed >>> 0;
    const random = (n) => {
        const { value, state } = nextRandom(rng);
        rng = state;
        return Math.floor(value * n);
    };
    const grid = Array.from({ length: ROWS }, () => new Array(COLS).fill('#'));
    const inside = (x, y) => x > 0 && y > 0 && x < COLS - 1 && y < ROWS - 1;
    const stack = [[1, 1]];
    grid[1][1] = '.';
    while (stack.length) {
        const [x, y] = stack[stack.length - 1];
        const next = DIRS.filter(([dx, dy]) => inside(x + dx * 2, y + dy * 2) && grid[y + dy * 2][x + dx * 2] === '#');
        if (!next.length) { stack.pop(); continue; }
        const [dx, dy] = next[random(next.length)];
        grid[y + dy][x + dx] = '.';
        grid[y + dy * 2][x + dx * 2] = '.';
        stack.push([x + dx * 2, y + dy * 2]);
    }
    for (let y = 1; y < ROWS - 1; y += 2) {
        for (let x = 1; x < COLS - 1; x += 2) {
            const exits = DIRS.filter(([dx, dy]) => grid[y + dy][x + dx] === '.').length;
            if (exits > 1) continue;
            const walls = DIRS.filter(([dx, dy]) => inside(x + dx * 2, y + dy * 2) && grid[y + dy][x + dx] === '#');
            const [dx, dy] = walls[random(walls.length)];
            grid[y + dy][x + dx] = '.';
        }
    }
    return grid.map(row => row.join(''));
}

// (tx, ty) までの道のり（届かないマスは -1）
export function distances(grid, tx, ty) {
    const dist = new Array(COLS * ROWS).fill(-1);
    if (!isOpen(grid, tx, ty)) return dist;
    const queue = [ty * COLS + tx];
    dist[queue[0]] = 0;
    for (let i = 0; i < queue.length; i++) {
        const at = queue[i];
        const x = at % COLS;
        const y = (at - x) / COLS;
        for (const [dx, dy] of DIRS) {
            const to = (y + dy) * COLS + x + dx;
            if (isOpen(grid, x + dx, y + dy) && dist[to] < 0) {
                dist[to] = dist[at] + 1;
                queue.push(to);
            }
        }
    }
    return dist;
}
