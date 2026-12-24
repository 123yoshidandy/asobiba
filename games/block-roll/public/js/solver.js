/**
 * 幅優先の探索で、穴に入れるまでのいちばん短い手順を求める
 */

import { roll, DIRS } from './game.js';

const keyOf = (s) => `${s.x},${s.y},${s.o},${s.bridges}`;

export function solve(board, from) {
    const seen = new Set([keyOf(from)]);
    let front = [{ state: from, path: null }];
    while (front.length) {
        const next = [];
        for (const node of front) {
            for (const dir of DIRS) {
                const result = roll(board, node.state, dir);
                if (result.fell) continue;
                const key = keyOf(result.state);
                if (seen.has(key)) continue;
                seen.add(key);
                const child = { state: result.state, path: { dir, before: node.path } };
                if (result.win) {
                    const moves = [];
                    for (let p = child.path; p; p = p.before) moves.unshift(p.dir);
                    return moves;
                }
                next.push(child);
            }
        }
        front = next;
    }
    return null;
}
