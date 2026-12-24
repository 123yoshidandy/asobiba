/**
 * どんぐりの小道のルール（DOM に触れない）
 *
 * 60 分の 1 秒の固定の刻みで進める。位置は「マス・向き・進んだ分（1マス = 240）」の整数。
 * 乱数は状態の rng だけを使う。同じシードと難しさに、同じ刻みで同じ操作を入れれば、同じ結果になる（replay）
 * 操作（applyCommand）：{ type: 'turn', dir }（0 上 / 1 右 / 2 下 / 3 左。次の分かれ道で曲がる。逆向きはすぐ戻る）
 */

import { nextRandom } from './random.js';
import { COLS, ROWS, DIRS, isOpen, buildMaze, distances } from './maze.js';

export const FPS = 60;
export const UNIT = 240;
export const STAGES = 5;
export const PLAYER_SPEED = 16;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// wander：道を気まぐれに選ぶ割合 / sleep：ねむりきのこが効く刻みの数
export const RULES = {
    easy: { chasers: 2, speed: 9, lives: 5, wander: 0.55, sleep: 540 },
    normal: { chasers: 3, speed: 12, lives: 3, wander: 0.3, sleep: 420 },
    strong: { chasers: 4, speed: 14, lives: 3, wander: 0.12, sleep: 270 }
};
export const START = { x: 5, y: 13 };
export const HOMES = [{ x: 1, y: 1 }, { x: 11, y: 1 }, { x: 5, y: 1 }, { x: 7, y: 1 }];
export const MUSHROOMS = [[1, 3], [11, 3], [1, 11], [11, 11]];
const CORNERS = [[1, 1], [11, 1], [11, 13], [1, 13]];
const READY = 90;
const TOUCH = 150;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');

function random(state) {
    const { value, state: next } = nextRandom(state.rng);
    state.rng = next;
    return value;
}

export const position = (e) => ({
    x: e.x * UNIT + (e.dir >= 0 ? DIRS[e.dir][0] * e.t : 0),
    y: e.y * UNIT + (e.dir >= 0 ? DIRS[e.dir][1] * e.t : 0)
});

function resetActors(state) {
    state.player = { x: START.x, y: START.y, t: 0, dir: -1, face: 3, want: -1 };
    state.chasers = HOMES.slice(0, RULES[state.level].chasers).map((home, kind) => (
        { kind, x: home.x, y: home.y, t: 0, dir: -1, wait: 60 + kind * 150, sleep: 0 }
    ));
    state.ready = READY;
}

function setStage(state, stage) {
    state.stage = stage;
    state.stageFrame = 0;
    state.grid = buildMaze((state.seed + stage * 7919) >>> 0);
    const food = [];
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) food.push(isOpen(state.grid, x, y) ? 1 : 0);
    }
    food[START.y * COLS + START.x] = 0;
    for (const [x, y] of MUSHROOMS) food[y * COLS + x] = 2;
    state.food = food;
    state.left = food.filter(v => v === 1).length;
    resetActors(state);
}

export function createGame(seed, level = 'normal') {
    const lv = normalizeLevel(level);
    const state = { version: 1, seed: seed >>> 0, level: lv, rng: seed >>> 0, phase: 'play', frame: 0, score: 0, lives: RULES[lv].lives, log: [] };
    setStage(state, 1);
    return state;
}

export function applyCommand(state, command) {
    if (command?.type !== 'turn' || state.phase !== 'play') return false;
    const { dir } = command;
    const player = state.player;
    if (!Number.isInteger(dir) || dir < 0 || dir > 3 || player.want === dir) return false;
    player.want = dir;
    state.log.push({ type: 'turn', dir, frame: state.frame });
    return true;
}

function movePlayer(state, emit) {
    const p = state.player;
    // 逆向きは、道の途中でもすぐに戻る
    if (p.t > 0 && p.want === (p.dir + 2) % 4) {
        p.x += DIRS[p.dir][0];
        p.y += DIRS[p.dir][1];
        p.dir = p.want;
        p.face = p.dir;
        p.t = UNIT - p.t;
    }
    let rest = PLAYER_SPEED;
    while (rest > 0) {
        if (p.t === 0) {
            const open = (d) => d >= 0 && isOpen(state.grid, p.x + DIRS[d][0], p.y + DIRS[d][1]);
            if (open(p.want)) p.dir = p.want;
            else if (!open(p.dir)) p.dir = -1;
            if (p.dir < 0) return;
            p.face = p.dir;
        }
        const move = Math.min(rest, UNIT - p.t);
        p.t += move;
        rest -= move;
        if (p.t === UNIT) {
            p.x += DIRS[p.dir][0];
            p.y += DIRS[p.dir][1];
            p.t = 0;
            eat(state, emit);
        }
    }
}

function eat(state, emit) {
    const at = state.player.y * COLS + state.player.x;
    const item = state.food[at];
    if (!item) return;
    state.food[at] = 0;
    if (item === 1) {
        state.left--;
        state.score += 10;
        emit?.({ type: 'acorn' });
    } else {
        for (const c of state.chasers) c.sleep = RULES[state.level].sleep;
        state.score += 100;
        emit?.({ type: 'mushroom' });
    }
}

// 分かれ道で、追っ手が進む向きを決める。kind：0 まっすぐ追う / 1 先回り / 2 見回り / 3 近づくと離れる
function chooseDir(state, c) {
    const back = c.dir >= 0 ? (c.dir + 2) % 4 : -1;
    let dirs = [0, 1, 2, 3].filter(d => d !== back && isOpen(state.grid, c.x + DIRS[d][0], c.y + DIRS[d][1]));
    if (!dirs.length) return back;
    if (dirs.length === 1) return dirs[0];
    if (random(state) < RULES[state.level].wander) return dirs[Math.floor(random(state) * dirs.length)];
    const p = state.player;
    const corner = CORNERS[(c.kind + Math.floor(state.stageFrame / 360)) % 4];
    let target = [p.x, p.y];
    if (state.stageFrame % 1500 < 300 || c.kind === 2) target = corner;
    else if (c.kind === 1) {
        for (let n = 3; n > 0; n--) {
            const x = p.x + DIRS[p.face][0] * n;
            const y = p.y + DIRS[p.face][1] * n;
            if (isOpen(state.grid, x, y)) { target = [x, y]; break; }
        }
    } else if (c.kind === 3 && Math.abs(p.x - c.x) + Math.abs(p.y - c.y) < 4) target = corner;
    const dist = distances(state.grid, target[0], target[1]);
    const value = (d) => dist[(c.y + DIRS[d][1]) * COLS + c.x + DIRS[d][0]];
    let best = dirs[0];
    for (const d of dirs) if (value(d) >= 0 && value(d) < value(best)) best = d;
    return best;
}

function moveChaser(state, c) {
    let rest = Math.min(PLAYER_SPEED, RULES[state.level].speed + Math.floor((state.stage - 1) / 2));
    while (rest > 0) {
        if (c.t === 0) c.dir = chooseDir(state, c);
        if (c.dir < 0) return;
        const move = Math.min(rest, UNIT - c.t);
        c.t += move;
        rest -= move;
        if (c.t === UNIT) {
            c.x += DIRS[c.dir][0];
            c.y += DIRS[c.dir][1];
            c.t = 0;
        }
    }
}

function touch(state, emit) {
    const p = position(state.player);
    for (const c of state.chasers) {
        if (c.wait > 0) continue;
        const q = position(c);
        if (Math.abs(p.x - q.x) + Math.abs(p.y - q.y) >= TOUCH) continue;
        if (c.sleep > 0) {
            // ねむっている追っ手は、巣へ送り返せる
            Object.assign(c, { x: HOMES[c.kind].x, y: HOMES[c.kind].y, t: 0, dir: -1, wait: 240, sleep: 0 });
            state.score += 200;
            emit?.({ type: 'send' });
            continue;
        }
        state.lives--;
        emit?.({ type: 'caught' });
        if (state.lives <= 0) state.phase = 'over';
        else resetActors(state);
        return;
    }
}

// 1刻み進める
export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (state.ready > 0) {
        state.ready--;
        return;
    }
    state.stageFrame++;
    movePlayer(state, emit);
    for (const c of state.chasers) {
        if (c.wait > 0) c.wait--;
        else if (c.sleep > 0) c.sleep--;
        else moveChaser(state, c);
    }
    if (state.left === 0) {
        state.score += 1000;
        if (state.stage >= STAGES) {
            state.phase = 'clear';
            state.score += state.lives * 1000;
            emit?.({ type: 'clear' });
        } else {
            setStage(state, state.stage + 1);
            emit?.({ type: 'stage', stage: state.stage });
        }
        return;
    }
    touch(state, emit);
}

export function replay(seed, level, log, frames) {
    const state = createGame(seed, level);
    let at = 0;
    while (state.phase === 'play') {
        while (at < log.length && log[at].frame === state.frame) applyCommand(state, log[at++]);
        if (state.frame >= frames) break;
        step(state);
    }
    return state;
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (!Array.isArray(saved.grid) || saved.grid.length !== ROWS || !Array.isArray(saved.food) || !Array.isArray(saved.log) || !saved.player || !Array.isArray(saved.chasers)) return null;
    return JSON.parse(JSON.stringify(saved));
}
