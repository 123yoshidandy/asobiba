/**
 * ピンを抜いて色の玉を器へ落とすパズルのルール（DOM に触れない）
 *
 * 部屋は段と列に並び、出口の管は1つ下の段（いちばん下は器）へつながる
 *   底のピン（gate）：抜くと、部屋の玉が出口へ落ちる
 *   切りかえピン（turn）：抜くと、出口がもう一方の管（alt）になる
 * 行き先の番号は、0 以上が部屋、負の数が器（-1 が左の器）。器の色が -1 のものは穴
 * 操作は pull（ピンの番号）だけ。順番を記録して再現する
 */

import { LEVEL_DATA } from './levels.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const normalizeLevel = (value) => (LEVELS.includes(value) ? value : 'normal');
export const stageCount = (level) => LEVEL_DATA[level].length;
export const normalizeStage = (level, stage) => (Number.isInteger(stage) && stage >= 0 && stage < stageCount(level) ? stage : 0);
export const boardOf = (state) => LEVEL_DATA[state.level][state.stage];

// ピンの一覧（部屋の順。底のピン、切りかえピンの順）
export function pinsOf(board) {
    const pins = [];
    board.nodes.forEach((node, i) => {
        if (node.hold) pins.push({ node: i, type: 'gate' });
        if (node.alt !== undefined) pins.push({ node: i, type: 'turn' });
    });
    return pins;
}

// 盤の最初の中身
export function initialBoard(board) {
    return {
        pulled: pinsOf(board).map(() => false),
        rooms: board.nodes.map((node) => Array(node.count ?? 0).fill(node.color)),
        cups: board.cups.map(() => []),
        failed: null
    };
}

const isPulled = (board, pos, node, type) => pinsOf(board).some((pin, i) => pos.pulled[i] && pin.node === node && pin.type === type);
export const exitOf = (board, pos, i) => (isPulled(board, pos, i, 'turn') ? board.nodes[i].alt : board.nodes[i].out);

// ピンを1本抜いた後の中身を pos に書く。戻り値：玉の動き { path, color, count }（動かなければ null）
export function pullPin(board, pos, index) {
    const pin = pinsOf(board)[index];
    pos.pulled[index] = true;
    if (pin.type !== 'gate' || !pos.rooms[pin.node].length) return null;
    const balls = pos.rooms[pin.node];
    pos.rooms[pin.node] = [];
    const color = balls[0];
    const path = [pin.node];
    let at = pin.node;
    for (;;) {
        const next = exitOf(board, pos, at);
        path.push(next);
        if (next < 0) {
            const cup = -next - 1;
            pos.cups[cup].push(...balls);
            if (board.cups[cup] !== color) pos.failed = board.cups[cup] < 0 ? 'hole' : 'wrong';
            break;
        }
        const mixed = pos.rooms[next].some((c) => c !== color);
        const holding = board.nodes[next].hold && !isPulled(board, pos, next, 'gate');
        if (mixed || holding) {
            pos.rooms[next].push(...balls);
            if (mixed) pos.failed = 'mix';
            break;
        }
        at = next;
    }
    return { path, color, count: balls.length };
}

export const solved = (pos) => !pos.failed && pos.rooms.every((room) => !room.length);

const clone = (pos) => ({ pulled: [...pos.pulled], rooms: pos.rooms.map((r) => [...r]), cups: pos.cups.map((c) => [...c]), failed: pos.failed });
const keyOf = (pos) => `${pos.pulled.map((p) => (p ? 1 : 0)).join('')}|${pos.rooms.map((r) => r.join('')).join(',')}`;

// すべての抜き順を調べる。戻り値：クリアまでの最も短いピンの列（解けなければ null）
export function solve(board, start = initialBoard(board), memo = new Map()) {
    if (start.failed) return null;
    if (solved(start)) return [];
    const key = keyOf(start);
    if (memo.has(key)) return memo.get(key);
    let best = null;
    for (let i = 0; i < start.pulled.length; i++) {
        if (start.pulled[i]) continue;
        const next = clone(start);
        pullPin(board, next, i);
        const rest = solve(board, next, memo);
        if (rest && (!best || rest.length + 1 < best.length)) best = [i, ...rest];
    }
    memo.set(key, best);
    return best;
}

export function createGame({ level = 'normal', seed = 1, stage = 0 } = {}) {
    const difficulty = normalizeLevel(level);
    const number = normalizeStage(difficulty, stage);
    return { level: difficulty, stage: number, seed: seed >>> 0, phase: 'play', ...initialBoard(LEVEL_DATA[difficulty][number]), log: [] };
}

export function applyCommand(state, command, onEvent = () => {}) {
    const index = command?.pin;
    if (state.phase !== 'play' || command?.type !== 'pull' || !Number.isInteger(index) || state.pulled[index] !== false) return false;
    const move = pullPin(boardOf(state), state, index);
    state.log.push(index);
    onEvent({ type: 'pull', move });
    if (state.failed || solved(state)) {
        state.phase = 'over';
        onEvent({ type: 'over' });
    }
    return true;
}

// 次に抜くと解けるピン（もう解けないときは null）
export function suggest(state) {
    const path = state.phase === 'play' ? solve(boardOf(state), state) : null;
    return path?.length ? path[0] : null;
}

export const outcomeOf = (state) => {
    const won = state.phase === 'over' && !state.failed;
    return { score: won ? 1 : 0, won, stage: state.stage };
};

export function replay(options, log) {
    const state = createGame(options);
    for (const pin of log) {
        if (!applyCommand(state, { type: 'pull', pin })) throw new Error('記録を再現できません');
    }
    return state;
}

// 保存は、抜いた順から作り直す（面の中身を直したときに、合わない保存は捨てる）
export function restore(saved) {
    if (!saved || !LEVELS.includes(saved.level) || !Array.isArray(saved.log) || saved.phase !== 'play') return null;
    if (normalizeStage(saved.level, saved.stage) !== saved.stage) return null;
    try {
        const state = replay(saved, saved.log);
        return state.phase === 'play' ? state : null;
    } catch {
        return null;
    }
}
