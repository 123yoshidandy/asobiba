/**
 * ゲームの状態と操作（DOM に触れない）
 * 操作はすべて applyCommand を通して記録し、問題と記録から同じ局面を再現できる
 *   クロスワード：{type:'put', cell, ch}（ch が '' なら消す）・{type:'check'}・{type:'hint', cell}・{type:'undo'}
 *   言葉探し：{type:'find', from:[行,列], to:[行,列]}・{type:'hint'}
 */

import { CROSS_LEVELS, makeCrossword } from './crossword.js';
import { SEARCH_LEVELS, makeSearch, lineCells } from './search.js';
import { KANA } from './kana.js';
import { createSeed } from './random.js';

export const MODES = ['cross', 'search'];
export const MODE_LABELS = { cross: 'クロスワード', search: '言葉探し' };
export const LEVELS = ['easy', 'normal', 'hard'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', hard: 'むずかしい' };
export const sizeOf = (mode, level) => (mode === 'search' ? SEARCH_LEVELS : CROSS_LEVELS)[level].size;

function blank(mode, level, puzzle) {
    return {
        mode, level, puzzle,
        values: mode === 'cross' ? puzzle.cells.map(() => '') : [],
        marks: [], revealed: [], history: [], found: [], hinted: [], log: [],
        hints: 0, checks: 0, seconds: 0, done: false
    };
}

export function createGame({ mode = 'cross', level = 'normal', seed = createSeed(), avoid = [] } = {}) {
    const make = mode === 'search' ? makeSearch : makeCrossword;
    return blank(mode, level, make(level, seed, avoid));
}

const without = (list, value) => list.filter((item) => item !== value);
const isOpen = (state, cell) => Number.isInteger(cell) && cell >= 0 && Boolean(state.puzzle.cells[cell]);

function crossCommand(state, command) {
    const { cells } = state.puzzle;
    const { cell } = command;
    switch (command.type) {
        case 'put': {
            const ch = command.ch;
            if (!isOpen(state, cell) || state.revealed.includes(cell) || (ch !== '' && !KANA.has(ch))) return false;
            if (state.values[cell] === ch) return false;
            state.history.push({ cell, prev: state.values[cell] });
            state.values[cell] = ch;
            state.marks = without(state.marks, cell);
            return true;
        }
        case 'check':
            state.marks = state.values.map((v, i) => (v && v !== cells[i] ? i : -1)).filter((i) => i >= 0);
            state.checks++;
            return true;
        case 'hint':
            if (!isOpen(state, cell) || state.values[cell] === cells[cell]) return false;
            state.values[cell] = cells[cell];
            state.revealed.push(cell);
            state.marks = without(state.marks, cell);
            state.history = state.history.filter((h) => h.cell !== cell);
            state.hints++;
            return true;
        case 'undo': {
            const last = state.history.pop();
            if (!last) return false;
            state.values[last.cell] = last.prev;
            state.marks = without(state.marks, last.cell);
            return true;
        }
        default:
            return false;
    }
}

const textOf = (puzzle, at) => at.map((i) => puzzle.cells[i]).join('');

function searchCommand(state, command) {
    const { puzzle } = state;
    const found = new Set(state.found.map((f) => f.index));
    if (command.type === 'find') {
        const at = lineCells(puzzle.size, command.from, command.to);
        if (!at) return false;
        // どちら向きになぞってもよい
        const text = textOf(puzzle, at);
        const back = textOf(puzzle, [...at].reverse());
        const index = puzzle.words.findIndex((w, i) => !found.has(i) && (w.word === text || w.word === back));
        if (index < 0) return false;
        state.found.push({ index, from: [...command.from], to: [...command.to] });
        return true;
    }
    if (command.type === 'hint') {
        const word = puzzle.words.find((w, i) => !found.has(i) && !state.hinted.includes(i));
        if (!word) return false;
        state.hinted.push(puzzle.words.indexOf(word));
        state.hints++;
        return true;
    }
    return false;
}

export function isSolved(state) {
    if (state.mode === 'search') return state.found.length === state.puzzle.words.length;
    return state.puzzle.cells.every((ch, i) => ch === '' || state.values[i] === ch);
}

export function applyCommand(state, command) {
    if (!state || state.done || !command) return false;
    const ok = state.mode === 'search' ? searchCommand(state, command) : crossCommand(state, command);
    if (!ok) return false;
    state.log.push({ ...command });
    state.done = isSolved(state);
    return true;
}

export function replay(mode, level, puzzle, log) {
    const state = blank(mode, level, puzzle);
    for (const command of log) applyCommand(state, command);
    return state;
}

// 保存する形（問題そのものを持つので、言葉の表を直しても続きが開ける）
// startedAt は画面が付ける局の目印（成績の id）。付いていれば保存にも残す
export const toSave = ({ mode, level, puzzle, log, seconds, startedAt }) => ({ mode, level, puzzle, log, seconds, ...(startedAt ? { startedAt } : {}) });

function validPuzzle(mode, level, puzzle) {
    const size = sizeOf(mode, level);
    if (puzzle?.size !== size || !Array.isArray(puzzle.cells) || puzzle.cells.length !== size * size) return false;
    if (!puzzle.cells.every((c) => typeof c === 'string') || !Array.isArray(puzzle.words) || !puzzle.words.length) return false;
    const cell = (n) => Number.isInteger(n) && n >= 0 && n < size;
    return puzzle.words.every((w) => typeof w?.word === 'string' && (mode === 'search'
        ? lineCells(size, w.from, w.to) !== null
        : cell(w.row) && cell(w.col) && (w.dir === 'a' || w.dir === 'd') && typeof w.clue === 'string' && Number.isInteger(w.num)));
}

// 保存から戻す。壊れている・解き終わっているものは null
export function restore(saved) {
    const { mode, level, puzzle, log, seconds } = saved ?? {};
    if (!MODES.includes(mode) || !LEVELS.includes(level) || !Array.isArray(log) || !log.length) return null;
    if (!validPuzzle(mode, level, puzzle) || log.some((c) => !c || typeof c !== 'object')) return null;
    const state = replay(mode, level, puzzle, log);
    state.seconds = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    if (Number.isFinite(saved.startedAt)) state.startedAt = saved.startedAt;
    return state.done ? null : state;
}
