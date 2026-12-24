/**
 * 試験用の自動の打ち手（画面では使わない）
 * 陸の上から「まっすぐ出て、曲がって、戻る」四角い切り取りをいくつか先まで試し、ミスせず一番広く取れるものを打つ
 * 合うものがないときは、陸の上を少し動いて待つ
 */

import { W, H, EMPTY, LAND, DIRS, MOVE_FRAMES, createGame, applyCommand, step, cellAt } from './game.js';

const copy = (state) => ({
    ...state, grid: state.grid.slice(), player: { ...state.player }, home: { ...state.home }, log: [],
    balls: state.balls.map(b => ({ ...b })), walkers: state.walkers.map(w => ({ ...w }))
});

// plan：[向き, マス数] の列。最後の辺は、陸に着くまで。戻り値：ミスしたら null
function run(state, plan) {
    const lives = state.lives;
    let limit = 1500;
    for (let i = 0; i < plan.length; i++) {
        const [dir, cells] = plan[i];
        applyCommand(state, { type: 'turn', dir });
        let moved = 0;
        while (moved < cells) {
            const { x, y } = state.player;
            const drawing = state.drawing;
            step(state);
            if (state.lives < lives || --limit < 0) return null;
            if (state.phase !== 'play' || state.waiting === 'clear') return state;
            if (drawing && !state.drawing) return state;
            if (state.player.x !== x || state.player.y !== y) moved++;
            else if (!state.dir && !state.moveWait) break;
        }
    }
    return state;
}

// 陸の上だけを通って行ける場所と、そこまでの道
function paths(state) {
    const seen = new Map([[state.player.y * W + state.player.x, []]]);
    const queue = [state.player];
    for (let q = 0; q < queue.length; q++) {
        const { x, y } = queue[q];
        for (let dir = 1; dir <= 4; dir++) {
            const nx = x + DIRS[dir][0];
            const ny = y + DIRS[dir][1];
            if (cellAt(state, nx, ny) !== LAND || seen.has(ny * W + nx)) continue;
            const path = seen.get(y * W + x).map(leg => [...leg]);
            if (path.length && path[path.length - 1][0] === dir) path[path.length - 1][1]++;
            else path.push([dir, 1]);
            seen.set(ny * W + nx, path);
            queue.push({ x: nx, y: ny });
        }
    }
    return seen;
}

// 陸から空き地へ出る場所（近い順）
function exits(state) {
    const list = [];
    for (const [key, path] of paths(state)) {
        const x = key % W;
        const y = (key - x) / W;
        for (let dir = 1; dir <= 4; dir++) {
            if (cellAt(state, x + DIRS[dir][0], y + DIRS[dir][1]) === EMPTY) list.push({ dir, path });
        }
    }
    return list;
}

export function choosePlan(state, tries = 60, offset = 0) {
    const list = exits(state);
    let best = null;
    const stride = Math.max(1, Math.floor(list.length / 12));
    let count = 0;
    for (let k = 0; k < list.length && count < tries; k += stride) {
        const { dir, path } = list[(k + offset) % list.length];
        for (const depth of [3, 7, 12]) {
            for (const width of [4, 10]) {
                for (const side of [dir % 4 + 1, (dir + 2) % 4 + 1]) {
                    if (count >= tries) break;
                    count++;
                    const plan = [...path, [dir, depth], [side, width], [(dir + 1) % 4 + 1, H]];
                    const end = run(copy(state), plan);
                    if (!end || end.drawing) continue;
                    const gain = end.stage > state.stage || end.waiting === 'clear' ? 10000 : end.claimed - state.claimed;
                    if (gain <= 0) continue;
                    const value = gain / (20 + path.reduce((n, leg) => n + leg[1], 0) + depth * 2 + width);
                    if (!best || value > best.value) best = { plan, value };
                }
            }
        }
    }
    return best?.plan ?? null;
}

// 最後まで遊ぶ。戻り値：終わった（または打ち切った）状態
export function playGame({ level, seed, limit = 60 * 60 * 20, tries = 60 }) {
    const state = createGame({ level, seed });
    let turn = 0;
    while (state.phase === 'play' && state.frame < limit) {
        if (state.waiting) { step(state); continue; }
        const plan = choosePlan(state, tries, turn++);
        if (plan) run(state, plan);
        else for (let i = 0; i < MOVE_FRAMES * 3 && state.phase === 'play'; i++) step(state);
    }
    return state;
}
