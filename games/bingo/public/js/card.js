/**
 * ビンゴのカード（DOM に依存しない）
 * 5×5。列は B・I・N・G・O で、B は 1〜15、I は 16〜30、N は 31〜45、G は 46〜60、O は 61〜75 から、列ごとに5つ（重ならない）
 * 中央（N の真ん中）は「フリー」で、最初から印がついている。マスの番号は 行×5＋列（0〜24）
 * そろえる形（モード）：line＝縦・横・斜めのどれか1本、corners＝四隅の4つ、blackout＝全部（24マス）
 */

import { shuffle } from './random.js';

export const LETTERS = ['B', 'I', 'N', 'G', 'O'];
export const SIZE = 5;
export const CELLS = SIZE * SIZE;
export const FREE_CELL = 12;
export const BALLS = 75;
export const MODES = ['line', 'corners', 'blackout'];
export const MODE_LABELS = { line: 'ビンゴ', corners: '4隅', blackout: '全部' };
export const MODE_NOTES = {
    line: '縦・横・斜めのどれか1本をそろえる',
    corners: 'カードの四隅の4つをそろえる',
    blackout: 'カードの全部（24マス）をそろえる'
};

export const normalizeMode = (mode) => (MODES.includes(mode) ? mode : 'line');

// 数字（1〜75）の列（0〜4）と、B-12 のような呼び名
export const columnOf = (number) => Math.floor((number - 1) / 15);
export const letterOf = (number) => LETTERS[columnOf(number)];
export const ballLabel = (number) => `${letterOf(number)}-${number}`;

// 5つ並んだ線（横5・縦5・斜め2）
export const LINES = (() => {
    const lines = [];
    for (let r = 0; r < SIZE; r++) lines.push(Array.from({ length: SIZE }, (_, c) => r * SIZE + c));
    for (let c = 0; c < SIZE; c++) lines.push(Array.from({ length: SIZE }, (_, r) => r * SIZE + c));
    lines.push(Array.from({ length: SIZE }, (_, i) => i * SIZE + i));
    lines.push(Array.from({ length: SIZE }, (_, i) => i * SIZE + (SIZE - 1 - i)));
    return lines;
})();

const PATTERNS = {
    line: LINES,
    corners: [[0, SIZE - 1, CELLS - SIZE, CELLS - 1]],
    blackout: [Array.from({ length: CELLS }, (_, i) => i)]
};

// モードの、そろえる形（マスの番号の並びの一覧）
export const patternsOf = (mode) => PATTERNS[normalizeMode(mode)];

// 新しいカード：マスの数字の並び（フリーは 0）。乱数は呼ぶ側のシード付きの乱数
export function generateCells(random) {
    const cells = Array(CELLS).fill(0);
    for (let c = 0; c < SIZE; c++) {
        const pool = Array.from({ length: 15 }, (_, i) => c * 15 + 1 + i);
        shuffle(pool, random);
        for (let r = 0; r < SIZE; r++) cells[r * SIZE + c] = pool[r];
    }
    cells[FREE_CELL] = 0;
    return cells;
}

// 印の初期状態（フリーだけ印がついている）
export const freshMarks = () => Array.from({ length: CELLS }, (_, i) => i === FREE_CELL);

// そろった形の番号（patternsOf の何番目か）の一覧
export function completePatterns(marks, mode) {
    const done = [];
    patternsOf(mode).forEach((pattern, index) => {
        if (pattern.every(cell => marks[cell])) done.push(index);
    });
    return done;
}

// あと何マスでそろうか（いちばん近い形で数える。そろっていれば 0）
export function needOf(marks, mode) {
    let best = Infinity;
    for (const pattern of patternsOf(mode)) {
        const missing = pattern.reduce((sum, cell) => sum + (marks[cell] ? 0 : 1), 0);
        if (missing < best) best = missing;
    }
    return best;
}

// リーチ（あと1マス）のとき、そのマスの番号の一覧
export function reachCells(marks, mode) {
    const cells = new Set();
    for (const pattern of patternsOf(mode)) {
        const missing = pattern.filter(cell => !marks[cell]);
        if (missing.length === 1) cells.add(missing[0]);
    }
    return [...cells].sort((a, b) => a - b);
}
