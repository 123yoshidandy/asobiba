/**
 * 盤の上の動き（DOM にも乱数にも触れない。対局の進行と CPU の読みで同じものを使う）
 * ロボットは { cell, dir, alive, flags, home }。home は、落ちたときに戻る場所
 */

import { SIZE } from './boards.js';

export const CARDS = {
    f1: { label: '1歩進む', short: '1歩', steps: 1 },
    f2: { label: '2歩進む', short: '2歩', steps: 2 },
    f3: { label: '3歩進む', short: '3歩', steps: 3 },
    b1: { label: '1歩下がる', short: '下がる', steps: 1, back: true },
    l: { label: '左を向く', short: '左', turn: 3 },
    r: { label: '右を向く', short: '右', turn: 1 },
    u: { label: '後ろを向く', short: '後ろ', turn: 2 }
};

// 次のマス。盤の外なら -1
export function nextCell(cell, dir) {
    const x = cell % SIZE;
    const y = Math.floor(cell / SIZE);
    if (dir === 0) return y === 0 ? -1 : cell - SIZE;
    if (dir === 1) return x === SIZE - 1 ? -1 : cell + 1;
    if (dir === 2) return y === SIZE - 1 ? -1 : cell + SIZE;
    return x === 0 ? -1 : cell - 1;
}

export const walled = (board, cell, dir) => board.walls.has(cell * 4 + dir);

export const robotAt = (robots, cell) => robots.findIndex(r => r.alive && r.cell === cell);

function place(board, robot, cell) {
    if (cell < 0 || board.pits.has(cell)) robot.alive = false;
    if (cell >= 0) robot.cell = cell;
}

// seat を dir へ1マス動かす。先にいるロボットは、まとめて押す。壁に当たれば、だれも動かない
export function push(board, robots, seat, dir) {
    const chain = [seat];
    let cell = robots[seat].cell;
    for (;;) {
        if (walled(board, cell, dir)) return false;
        cell = nextCell(cell, dir);
        const other = cell < 0 ? -1 : robotAt(robots, cell);
        if (other < 0) break;
        chain.push(other);
    }
    for (let i = chain.length - 1; i >= 0; i--) {
        const robot = robots[chain[i]];
        place(board, robot, nextCell(robot.cell, dir));
    }
    return true;
}

// 命令を1枚実行する。1マス・1回の向き変えごとに onStep を呼ぶ
export function applyCard(board, robots, seat, card, onStep) {
    const robot = robots[seat];
    const spec = CARDS[card];
    if (!robot.alive || !spec) return;
    if (spec.turn) {
        robot.dir = (robot.dir + spec.turn) % 4;
        onStep?.();
        return;
    }
    const dir = spec.back ? (robot.dir + 2) % 4 : robot.dir;
    for (let i = 0; i < spec.steps && robot.alive; i++) {
        if (!push(board, robots, seat, dir)) break;
        onStep?.();
    }
}

// コンベアは、乗っているロボットをいっせいに1マス運ぶ。行き先がぶつかる・空かないロボットは動かない
export function applyBelts(board, robots) {
    const moves = new Map();
    robots.forEach((robot, i) => {
        if (!robot.alive) return;
        const dir = board.belts[robot.cell];
        if (dir === undefined || walled(board, robot.cell, dir)) return;
        moves.set(i, nextCell(robot.cell, dir));
    });
    let changed = true;
    while (changed) {
        changed = false;
        for (const [i, to] of moves) {
            if (to < 0) continue;
            const blocker = robots.findIndex((r, j) => j !== i && r.alive && r.cell === to);
            const stuck = blocker >= 0 && (!moves.has(blocker) || moves.get(blocker) === robots[i].cell);
            const rivals = [...moves].filter(([j, other]) => j !== i && other === to).map(([j]) => j);
            if (stuck || rivals.length) {
                // 行き先がぶつかるロボットは、どれも動かない
                [i, ...rivals].forEach(j => moves.delete(j));
                changed = true;
                break;
            }
        }
    }
    moves.forEach((to, i) => place(board, robots[i], to));
    return moves.size > 0;
}

// 次の順番の旗の上にいるロボットは、旗を取る
export function touchFlags(board, robots) {
    let touched = false;
    robots.forEach(robot => {
        if (!robot.alive || board.flags[robot.flags] !== robot.cell) return;
        robot.flags++;
        robot.home = robot.cell;
        touched = true;
    });
    return touched;
}

// 落ちたロボットを、最後に旗を取った場所（まだなら始めの位置）に戻す。ふさがっていれば、いちばん近い空きマス
export function respawn(board, robots) {
    robots.forEach(robot => {
        if (robot.alive) return;
        const queue = [robot.home];
        const seen = new Set(queue);
        for (let i = 0; i < queue.length; i++) {
            const cell = queue[i];
            if (!board.pits.has(cell) && robotAt(robots, cell) < 0) {
                Object.assign(robot, { cell, dir: 0, alive: true });
                return;
            }
            for (let dir = 0; dir < 4; dir++) {
                const to = nextCell(cell, dir);
                if (to >= 0 && !seen.has(to)) {
                    seen.add(to);
                    queue.push(to);
                }
            }
        }
    });
}

// 1台だけで考えた、次の旗まで何枚の命令で着けるか（向きと壁・穴・コンベアを入れた幅優先探索）
const fields = new Map();
export function distanceField(board, flag) {
    const key = `${board.id}:${flag}`;
    if (fields.has(key)) return fields.get(key);
    const goal = board.flags[flag];
    const states = SIZE * SIZE * 4;
    const from = Array.from({ length: states }, () => []);
    const dist = new Array(states).fill(99);
    const queue = [];
    for (let s = 0; s < states; s++) {
        if (board.pits.has(Math.floor(s / 4))) continue;
        for (const card of Object.keys(CARDS)) {
            const robots = [{ cell: Math.floor(s / 4), dir: s % 4, alive: true, flags: 0, home: 0 }];
            applyCard(board, robots, 0, card);
            applyBelts(board, robots);
            const robot = robots[0];
            if (!robot.alive) continue;
            if (robot.cell === goal) {
                if (dist[s] > 1) {
                    dist[s] = 1;
                    queue.push(s);
                }
            } else from[robot.cell * 4 + robot.dir].push(s);
        }
    }
    for (let i = 0; i < queue.length; i++) {
        for (const s of from[queue[i]]) {
            if (dist[s] > dist[queue[i]] + 1) {
                dist[s] = dist[queue[i]] + 1;
                queue.push(s);
            }
        }
    }
    fields.set(key, dist);
    return dist;
}

export const distanceToNext = (board, robot) => (robot.flags >= board.flags.length ? 0 : distanceField(board, robot.flags)[robot.cell * 4 + robot.dir]);
