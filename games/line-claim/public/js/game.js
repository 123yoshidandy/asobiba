/**
 * 陣取りラインのルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。乱数は面の始まりの敵の位置と向きだけで、seed から作る
 * 盤はマス目。0＝まだ取っていない土地、1＝自分の土地、2＝引いている途中の線
 * 操作（applyCommand）：{ type: 'turn', dir }（0＝止まる、1＝上、2＝右、3＝下、4＝左）
 */

import { createRandom } from './random.js';

export const FPS = 60;
export const W = 36;
export const H = 44;
export const EDGE = 2;                       // はじめから自分の土地になっている縁の幅
export const STAGES = 8;
export const EMPTY = 0;
export const LAND = 1;
export const TRAIL = 2;
export const MOVE_FRAMES = 6;                // 1マス進むのにかかる刻み
export const MISS_FRAMES = 60;
export const CLEAR_FRAMES = 90;
export const INNER = (W - EDGE * 2) * (H - EDGE * 2);
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const DIRS = [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0]];
const BALL = 0.4;                            // 敵の半径（マス）
const TOUCH = 0.9;

// 難しさ：残り・目標の割合・敵の速さ（1秒のマス数）と増え方・面ごとの数・陸を回る敵が出る面
export const RULES = {
    easy: { lives: 5, goal: 70, speed: 5.5, faster: 0.3, balls: [1, 1, 2, 2, 3, 3, 4, 4], walkers: [5] },
    normal: { lives: 4, goal: 75, speed: 7, faster: 0.4, balls: [1, 2, 2, 3, 3, 4, 4, 5], walkers: [3] },
    strong: { lives: 3, goal: 80, speed: 8.5, faster: 0.45, balls: [2, 3, 3, 4, 4, 5, 5, 6], walkers: [2, 6] }
};

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const ballSpeed = (level, stage) => RULES[level].speed + RULES[level].faster * (stage - 1);
export const ballCount = (level, stage) => RULES[level].balls[stage - 1];
export const walkerCount = (level, stage) => RULES[level].walkers.filter(from => stage >= from).length;

export const cellAt = (state, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : state.grid[y * W + x]);

const freshGrid = () => Array.from({ length: W * H }, (_, i) => {
    const x = i % W;
    const y = Math.floor(i / W);
    return x < EDGE || x >= W - EDGE || y < EDGE || y >= H - EDGE ? LAND : EMPTY;
});

// 敵の向き：斜め。横と縦の速さの比だけを seed で変える（三角関数は使わないので、どの端末でも同じ）
function mover(random, x, y, speed) {
    const ratio = 0.6 + random() * 0.4;
    const wide = random() < 0.5;
    const a = speed / Math.sqrt(1 + ratio * ratio);
    const vx = wide ? a : a * ratio;
    const vy = wide ? a * ratio : a;
    return { x, y, vx: random() < 0.5 ? -vx : vx, vy: random() < 0.5 ? -vy : vy };
}

function setupStage(state) {
    const { level, stage } = state;
    const random = createRandom((state.seed ^ Math.imul(stage, 0x9e3779b1)) >>> 0);
    state.grid = freshGrid();
    state.player = { x: W >> 1, y: H - 1 };
    state.home = { ...state.player };
    state.dir = 0;
    state.next = 0;
    state.moveWait = 0;
    state.drawing = false;
    state.claimed = 0;
    const speed = ballSpeed(level, stage);
    state.balls = Array.from({ length: ballCount(level, stage) }, () => mover(
        random, EDGE + 3 + random() * (W - EDGE * 2 - 6), EDGE + 3 + random() * (H - EDGE * 2 - 16), speed));
    state.walkers = Array.from({ length: walkerCount(level, stage) }, (_, i) => mover(
        random, i ? W - 4.5 : 4.5, 0.7 + random() * 0.6, speed * 0.6));
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const id = normalizeLevel(level);
    const state = {
        version: 1, level: id, seed: seed >>> 0, phase: 'play', frame: 0, stage: 1, lives: RULES[id].lives,
        score: 0, wait: 0, waiting: null, log: []
    };
    setupStage(state);
    return state;
}

export const percentOf = (state) => Math.floor(state.claimed * 100 / INNER);

const opposite = (a, b) => a && b && (a - 1 + 2) % 4 === b - 1;

export function applyCommand(state, command) {
    const dir = command?.dir;
    if (command?.type !== 'turn' || state.phase !== 'play' || state.waiting || !Number.isInteger(dir) || dir < 0 || dir > 4) return false;
    // 線を引いている間は、止まれず、来た道へも戻れない
    if (state.drawing && (dir === 0 || opposite(state.dir, dir))) return false;
    if (dir === state.next) return false;
    state.next = dir;
    state.log.push([state.frame, dir]);
    return true;
}

// 敵のいない空き地と、引いた線を、自分の土地にする。戻り値：増えたマスの数
function claim(state) {
    const { grid } = state;
    const open = new Uint8Array(W * H);
    const stack = [];
    const visit = (x, y) => {
        const i = y * W + x;
        if (x < 0 || y < 0 || x >= W || y >= H || open[i] || grid[i] !== EMPTY) return;
        open[i] = 1;
        stack.push(i);
    };
    for (const b of state.balls) visit(Math.floor(b.x), Math.floor(b.y));
    while (stack.length) {
        const i = stack.pop();
        const x = i % W;
        const y = (i - x) / W;
        visit(x + 1, y);
        visit(x - 1, y);
        visit(x, y + 1);
        visit(x, y - 1);
    }
    let gained = 0;
    for (let i = 0; i < grid.length; i++) {
        if (grid[i] === LAND || open[i]) continue;
        grid[i] = LAND;
        gained++;
    }
    state.claimed += gained;
    return gained;
}

function miss(state, emit, reason) {
    state.lives--;
    for (let i = 0; i < state.grid.length; i++) if (state.grid[i] === TRAIL) state.grid[i] = EMPTY;
    if (state.drawing) state.player = { ...state.home };
    state.drawing = false;
    state.dir = 0;
    state.next = 0;
    state.wait = MISS_FRAMES;
    state.waiting = 'miss';
    emit?.({ type: 'miss', reason });
}

function close(state, emit) {
    const gained = claim(state);
    state.drawing = false;
    state.dir = 0;
    state.next = 0;
    // 大きく囲むほど、1マスの点が上がる
    const points = gained * 10 * (1 + Math.floor(gained / 128));
    state.score += points;
    emit?.({ type: 'claim', gained, points });
    const percent = percentOf(state);
    const { goal } = RULES[state.level];
    if (percent < goal) return;
    state.score += state.lives * 500 + (percent - goal) * 100;
    state.wait = CLEAR_FRAMES;
    state.waiting = 'clear';
    emit?.({ type: 'clear', stage: state.stage, percent });
}

function movePlayer(state, emit) {
    if (state.moveWait > 0) state.moveWait--;
    if (state.moveWait > 0) return;
    state.dir = state.next;
    if (!state.dir) return;
    const [dx, dy] = DIRS[state.dir];
    const x = state.player.x + dx;
    const y = state.player.y + dy;
    const cell = cellAt(state, x, y);
    if (cell < 0) {
        state.dir = 0;
        state.next = 0;
        return;
    }
    state.moveWait = MOVE_FRAMES;
    if (cell === TRAIL) {
        miss(state, emit, 'self');
        return;
    }
    if (cell === EMPTY) {
        if (!state.drawing) {
            state.drawing = true;
            state.home = { ...state.player };
            emit?.({ type: 'start' });
        }
        state.grid[y * W + x] = TRAIL;
    }
    state.player = { x, y };
    if (cell === LAND && state.drawing) close(state, emit);
}

// 斜めに進み、入れないマスに当たったら、当たった向きだけを返す
function bounce(state, m, open) {
    const nx = m.x + m.vx / FPS;
    if (open(cellAt(state, Math.floor(nx + Math.sign(m.vx) * BALL), Math.floor(m.y)))) m.x = nx;
    else m.vx = -m.vx;
    const ny = m.y + m.vy / FPS;
    if (open(cellAt(state, Math.floor(m.x), Math.floor(ny + Math.sign(m.vy) * BALL)))) m.y = ny;
    else m.vy = -m.vy;
}

const seaOpen = (cell) => cell === EMPTY || cell === TRAIL;
const landOpen = (cell) => cell === LAND;

const touches = (state, m) => {
    const dx = m.x - state.player.x - 0.5;
    const dy = m.y - state.player.y - 0.5;
    return dx * dx + dy * dy < TOUCH * TOUCH;
};

const onTrail = (state, m) => [[0, 0], [BALL, 0], [-BALL, 0], [0, BALL], [0, -BALL]]
    .some(([dx, dy]) => cellAt(state, Math.floor(m.x + dx), Math.floor(m.y + dy)) === TRAIL);

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (state.wait > 0) {
        if (--state.wait === 0) after(state, emit);
        return;
    }
    movePlayer(state, emit);
    if (state.waiting) return;
    for (const b of state.balls) bounce(state, b, seaOpen);
    for (const w of state.walkers) bounce(state, w, landOpen);
    if (state.drawing && state.balls.some(b => onTrail(state, b) || touches(state, b))) miss(state, emit, 'ball');
    else if (!state.drawing && state.walkers.some(w => touches(state, w))) miss(state, emit, 'walker');
}

// ミスのあと・面を取り終えたあとの続き
function after(state, emit) {
    const what = state.waiting;
    state.waiting = null;
    if (what === 'miss') {
        if (state.lives <= 0) {
            state.phase = 'over';
            emit?.({ type: 'over' });
            return;
        }
        // 陸を回る敵は、自分から遠い側へ移す
        state.walkers.forEach((w, i) => {
            w.x = state.player.x < W / 2 ? W - 1.5 : 0.5 + i * 0.3;
            w.y = state.player.y < H / 2 ? H - 1.5 + i * 0.3 : 0.5 + i * 0.3;
        });
        return;
    }
    if (state.stage >= STAGES) {
        state.phase = 'won';
        emit?.({ type: 'won' });
        return;
    }
    state.stage++;
    setupStage(state);
    emit?.({ type: 'stage', stage: state.stage });
}

export const outcomeOf = (state) => ({ score: state.score, won: state.phase === 'won' });

// 操作の記録から、同じ局面を作り直す
export function replay({ level, seed }, log, frames) {
    const state = createGame({ level, seed });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) applyCommand(state, { type: 'turn', dir: log[at++][1] });
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

const finite = (list) => list.every(Number.isFinite);

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (!Number.isInteger(saved.stage) || saved.stage < 1 || saved.stage > STAGES || !Array.isArray(saved.log)) return null;
    if (!Array.isArray(saved.grid) || saved.grid.length !== W * H || !saved.grid.every(c => c === EMPTY || c === LAND || c === TRAIL)) return null;
    if (!Array.isArray(saved.balls) || !Array.isArray(saved.walkers)) return null;
    if (![...saved.balls, ...saved.walkers].every(m => finite([m?.x, m?.y, m?.vx, m?.vy]))) return null;
    if (!finite([saved.player?.x, saved.player?.y, saved.home?.x, saved.home?.y, saved.lives, saved.score, saved.frame,
        saved.wait, saved.claimed, saved.dir, saved.next, saved.moveWait])) return null;
    return JSON.parse(JSON.stringify(saved));
}
