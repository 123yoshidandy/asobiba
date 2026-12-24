/**
 * 数字の組消しのルール（DOM に触れない）
 * 9列に並んだ数字から、同じ数か足して10になる2つを選んで消す
 * cells は左上から右へ、行の順の1列（0 は消えたマス）。行がすべて消えると詰める
 * 操作（applyCommand）：{ type: 'pair', a, b }・{ type: 'add' }（残りを下に書き足す）・{ type: 'undo' }・{ type: 'end' }（終える）
 * 乱数は seed から作る
 */

import { createRandom, randomInt, hashSeed } from './random.js';

export const FPS = 60;
export const COLS = 9;
export const MAX_CELLS = COLS * 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// start：はじめの数字の数 / adds：書き足せる回数
export const RULES = {
    easy: { start: 27, adds: 8 },
    normal: { start: 36, adds: 5 },
    strong: { start: 45, adds: 3 }
};
const PAIR_POINTS = 10;
const ROW_POINTS = 50;
const WIN_POINTS = 500;
const ADD_POINTS = 100;
const BOT_TRIES = 40;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const matches = (x, y) => x > 0 && y > 0 && (x === y || x + y === 10);

// i から各向き（次の数字・下・左下・右下）の、最初に残っている数字
function neighbors(cells, i) {
    const out = [];
    let j = i + 1;
    while (j < cells.length && !cells[j]) j++;
    if (j < cells.length) out.push(j);
    for (const [step, dc] of [[COLS, 0], [COLS - 1, -1], [COLS + 1, 1]]) {
        let col = (i % COLS) + dc;
        for (let k = i + step; k < cells.length && col >= 0 && col < COLS; k += step, col += dc) {
            if (!cells[k]) continue;
            out.push(k);
            break;
        }
    }
    return out;
}

// 2つが組にできる位置にあるか（数は見ない）
export function connected(cells, a, b) {
    const [i, j] = a < b ? [a, b] : [b, a];
    return i !== j && Boolean(cells[i]) && neighbors(cells, i).includes(j);
}

export function pairsOf(cells) {
    const list = [];
    for (let i = 0; i < cells.length; i++) {
        if (!cells[i]) continue;
        for (const j of neighbors(cells, i)) {
            if (matches(cells[i], cells[j]) && !list.some(([a, b]) => a === i && b === j)) list.push([i, j]);
        }
    }
    return list;
}

// 2つを消して、空になった行を詰める。戻り値：{ cells, rows（詰めた行の数） }
export function removePair(cells, a, b) {
    const next = cells.slice();
    next[a] = 0;
    next[b] = 0;
    const out = [];
    let rows = 0;
    for (let at = 0; at < next.length; at += COLS) {
        const row = next.slice(at, at + COLS);
        if (row.some(Boolean)) out.push(...row);
        else rows++;
    }
    return { cells: out, rows };
}

export const appendRest = (cells) => [...cells, ...cells.filter(Boolean)];

// 自動の打ち手：行が消える組を先に、次に上の組を取る。組がなければ書き足す。全部消せたら true
export function botSolves(start, adds, seed = 1) {
    const random = createRandom(seed);
    let cells = start.slice();
    let left = adds;
    for (let n = 0; n < 2000 && cells.length; n++) {
        const pairs = pairsOf(cells);
        if (!pairs.length) {
            if (!left || cells.length + cells.filter(Boolean).length > MAX_CELLS) return false;
            cells = appendRest(cells);
            left--;
            continue;
        }
        let best = null;
        for (const [a, b] of pairs) {
            const result = removePair(cells, a, b);
            const value = result.rows * 1000 - a * 0.1 + random() * 6;
            if (!best || value > best.value) best = { value, cells: result.cells };
        }
        cells = best.cells;
    }
    return !cells.length;
}

function dealDigits(count, random) {
    return Array.from({ length: count }, () => 1 + randomInt(random, 9));
}

// はじめの並び。やさしいは、自動の打ち手が解き切れた並びを選ぶ
export function deal(level, seed) {
    const rule = RULES[level];
    let cells = null;
    for (let attempt = 0; attempt < BOT_TRIES; attempt++) {
        const random = createRandom(hashSeed(`${seed}:${attempt}`));
        cells = dealDigits(rule.start, random);
        if (level !== 'easy' || botSolves(cells, rule.adds)) break;
    }
    return cells;
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const id = normalizeLevel(level);
    return {
        version: 1, level: id, seed: seed >>> 0, phase: 'play', cells: deal(id, seed >>> 0),
        adds: RULES[id].adds, pairs: 0, rows: 0, score: 0, won: false, log: []
    };
}

export const canAdd = (state) => state.phase === 'play' && state.adds > 0
    && state.cells.length + state.cells.filter(Boolean).length <= MAX_CELLS;
export const stuck = (state) => state.phase === 'play' && !pairsOf(state.cells).length && !canAdd(state);

// 組にできない理由（できるなら null）
export function pairProblem(state, a, b) {
    const { cells } = state;
    if (a === b || !cells[a] || !cells[b]) return 'その2つは選べません';
    if (!matches(cells[a], cells[b])) return '同じ数か、足して10になる2つを選びます';
    if (!connected(cells, a, b)) return '間に数字が残っていて、つながっていません';
    return null;
}

export function applyCommand(state, command) {
    if (state.phase !== 'play') return false;
    if (command?.type === 'pair') {
        const { a, b } = command;
        if (!Number.isInteger(a) || !Number.isInteger(b) || pairProblem(state, a, b)) return false;
        const result = removePair(state.cells, a, b);
        state.cells = result.cells;
        state.pairs++;
        state.rows += result.rows;
        state.score += PAIR_POINTS + result.rows * ROW_POINTS;
        state.log.push(['pair', a, b]);
        if (!state.cells.length) {
            state.phase = 'over';
            state.won = true;
            state.score += WIN_POINTS + state.adds * ADD_POINTS;
        }
        return true;
    }
    if (command?.type === 'add') {
        if (!canAdd(state)) return false;
        state.cells = appendRest(state.cells);
        state.adds--;
        state.log.push(['add']);
        return true;
    }
    if (command?.type === 'undo') {
        if (!state.log.length) return false;
        Object.assign(state, replay(state, state.log.slice(0, -1)));
        return true;
    }
    if (command?.type === 'end') {
        state.phase = 'over';
        state.log.push(['end']);
        return true;
    }
    return false;
}

const commandOf = ([type, a, b]) => ({ type, a, b });

export function replay({ level, seed }, log) {
    const state = createGame({ level, seed });
    for (const entry of log) applyCommand(state, commandOf(entry));
    return state;
}

// おすすめの組：行が消える組、次に上の組。組がなければ null
export function suggest(state) {
    if (state.phase !== 'play') return null;
    let best = null;
    for (const [a, b] of pairsOf(state.cells)) {
        const value = removePair(state.cells, a, b).rows * 1000 - a;
        if (!best || value > best.value) best = { value, a, b };
    }
    return best ? { a: best.a, b: best.b } : null;
}

export const outcomeOf = (state) => ({ score: state.score, won: state.won });

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (!Array.isArray(saved.cells) || !saved.cells.length || saved.cells.length > MAX_CELLS || !Array.isArray(saved.log)) return null;
    if (!saved.cells.every(v => Number.isInteger(v) && v >= 0 && v <= 9)) return null;
    if (![saved.seed, saved.adds, saved.score, saved.pairs, saved.rows].every(Number.isFinite)) return null;
    return JSON.parse(JSON.stringify(saved));
}
