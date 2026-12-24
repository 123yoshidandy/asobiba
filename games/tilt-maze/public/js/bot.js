/**
 * 自動の打ち手（試験と、難しさの確かめに使う。画面では使わない）
 * 穴を避けた道を求め、次のマスの中心へ向けて傾ける。react は傾きを直す間隔（刻み）、noise はぶれ、lag は見てから指が動くまでの遅れ（刻み）
 */

import { WIDTH, HEIGHT, TILT_MAX, boardOf, tileAt } from './game.js';
import { createRandom } from './random.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// goal から各マスへの道のり（穴の隣は遠回り扱い）
export function distances(board) {
    const dist = Array(WIDTH * HEIGHT).fill(Infinity);
    const goalY = board.findIndex(row => row.includes('G'));
    dist[goalY * WIDTH + board[goalY].indexOf('G')] = 0;
    for (let changed = true; changed;) {
        changed = false;
        for (let i = 0; i < dist.length; i++) {
            const x = i % WIDTH;
            const y = Math.floor(i / WIDTH);
            if (tileAt(board, x, y) === '#' || tileAt(board, x, y) === 'o') continue;
            const extra = DIRS.filter(([dx, dy]) => tileAt(board, x + dx, y + dy) === 'o').length * 0.6;
            for (const [dx, dy] of DIRS) {
                if (tileAt(board, x + dx, y + dy) === '#') continue;
                const next = dist[(y + dy) * WIDTH + x + dx] + 1 + extra;
                if (next < dist[i] - 1e-9) {
                    dist[i] = next;
                    changed = true;
                }
            }
        }
    }
    return dist;
}

export function createBot({ seed = 1, react = 6, noise = 1.5, speed = 2.2, lag = 0 } = {}) {
    const random = createRandom(seed);
    const cache = new Map();
    const seen = [];
    return (state) => {
        seen.push({ ...state.ball });
        if (seen.length > lag + 1) seen.shift();
        if (state.wait > 0 || state.frame % react) return null;
        const board = boardOf(state.level, state.stage);
        if (!cache.has(board)) cache.set(board, distances(board));
        const dist = cache.get(board);
        const { x, y, vx, vy } = seen[0];
        const cx = Math.floor(x);
        const cy = Math.floor(y);
        let best = [cx, cy, dist[cy * WIDTH + cx] ?? Infinity];
        for (const [dx, dy] of DIRS) {
            if (tileAt(board, cx + dx, cy + dy) === '#') continue;
            const d = dist[(cy + dy) * WIDTH + cx + dx];
            if (d < best[2]) best = [cx + dx, cy + dy, d];
        }
        const gx = best[0] + 0.5 - x;
        const gy = best[1] + 0.5 - y;
        // 曲がる前に、通る筋の真ん中へ寄せる
        const horizontal = best[0] !== cx;
        const fix = horizontal ? Math.abs(cy + 0.5 - y) : Math.abs(cx + 0.5 - x);
        const along = fix > 0.18 ? 0.35 : 1;
        const wantX = horizontal ? Math.sign(gx) * speed * along : gx * 4;
        const wantY = horizontal ? gy * 4 : Math.sign(gy) * speed * along;
        const tilt = (want, v) => Math.max(-TILT_MAX, Math.min(TILT_MAX, Math.round((want - v) * 3 + (random() - 0.5) * 2 * noise)));
        return { type: 'tilt', x: tilt(wantX, vx), y: tilt(wantY, vy) };
    };
}
