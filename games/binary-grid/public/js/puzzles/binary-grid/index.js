/**
 * ゼロイチならべ
 * マスに 0 か 1 を入れる。どの行・列も 0 と 1 が同じ数、同じ数字は3つ続かず、同じ並びの行・列はない
 * 問題・状態・入力の形は logic.js の先頭。理屈だけで解ける問題だけを作るので、解は1つ
 */

import { generate, countSolutions, violations, nextDeduction, propagate, digitOf, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 2 && size <= 12 && size % 2 === 0
        && Array.isArray(puzzle.givens) && puzzle.givens.length === size * size && puzzle.givens.every(v => v === 0 || v === 1 || v === 2);
};
const validCells = (puzzle, list) => Array.isArray(list) && list.length === puzzle.size * puzzle.size && list.every(v => v === 0 || v === 1 || v === 2);
const validState = (puzzle, state) => validCells(puzzle, state?.values) && validCells(puzzle, state.notes);

const cache = new Map();
function solutionOf(puzzle) {
    const key = puzzle.givens.join('');
    if (!cache.has(key)) {
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        cache.set(key, countSolutions(puzzle, 1).solution);
    }
    return cache.get(key);
}

const lineName = (unit) => (unit.kind === 'row' ? `上から${unit.index + 1}行目` : `左から${unit.index + 1}列目`);
const cellName = (size, cell) => `上から${Math.floor(cell / size) + 1}行目・左から${(cell % size) + 1}列目`;

function reason(size, d) {
    const v = digitOf(d.value);
    const o = digitOf(3 - d.value);
    if (d.rule === 'pair') return `${o} が2つ並んでいます。3つは続けられないので、ここは ${v} です`;
    if (d.rule === 'sandwich') return `両どなりが ${o} です。ここも ${o} にすると3つ続くので、${v} です`;
    if (d.rule === 'balance') return `${lineName(d.unit)}の ${o} は、もう ${size / 2} 個あります。残りは ${v} です`;
    if (d.rule === 'duplicate') return `ここを ${o} にすると、${lineName(d.unit)}が${lineName(d.twin)}と同じ並びになります。だから ${v} です`;
    return `${lineName(d.unit)}に入る並び方を全部調べると（${d.count}通り）、どれもここは ${v} です`;
}

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;

const binaryGrid = {
    id: 'binary-grid',
    name: 'ゼロイチならべ',
    rules: [
        'すべてのマスに、0 か 1 を入れます。どの行（よこ）にも、どの列（たて）にも、0 と 1 が同じ数だけ入ります（6×6 なら 3 個ずつ）。',
        '同じ数字は、よこにも、たてにも、3つ続けて並べられません。2つまでです。',
        'すっかり同じ並びの行が2つあってはいけません。列どうしも同じです。色のついたマスは、はじめから入っている数字で、動かせません。'
    ],
    controls: 'マスを押すたびに、0 → 1 → 空き と切り替わります。「メモ」にすると、小さな下書きの数字になります。',
    controlsShort: 'マスを押すと 0 → 1 → 空き',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: `${sizeLabel('hard')}（数字が少なめ）` },
    cpuSecondsPerStep: 2.5,
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = countSolutions(puzzle, limit);
        return { count, solution: solution ? { values: solution.slice(), notes: new Array(solution.length).fill(0) } : null };
    },

    initialState: (puzzle) => ({ values: puzzle.givens.slice(), notes: new Array(puzzle.givens.length).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || (input.type !== 'set' && input.type !== 'note')) return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.givens.length || puzzle.givens[cell]) return state;
        if (value !== 0 && value !== 1 && value !== 2) return state;
        const notes = state.notes.slice();
        if (input.type === 'note') {
            if (state.values[cell] || notes[cell] === value) return state;
            notes[cell] = value;
            return { values: state.values, notes };
        }
        if (state.values[cell] === value && !notes[cell]) return state;
        const values = state.values.slice();
        values[cell] = value;
        notes[cell] = 0;
        return { values, notes };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const values = state.values.map((v, i) => puzzle.givens[i] || v);
        const { cells } = violations(puzzle.size, values);
        return { solved: !cells.length && values.every(Boolean), errors: cells.filter(c => !puzzle.givens[c]) };
    },

    // 次の一手：まちがいがあれば消す。なければ、理屈で決まるマスを理由つきで示す
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || binaryGrid.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const wrong = state.values.findIndex((v, i) => v && !puzzle.givens[i] && v !== answer[i]);
        if (wrong >= 0) return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: 'この数字はちがいます。消しましょう' };
        const grid = state.values.map((v, i) => puzzle.givens[i] || v);
        const { level } = Object.values(SPECS).find(s => s.size === puzzle.size) ?? SPECS.hard;
        const d = nextDeduction(puzzle.size, grid, level) ?? nextDeduction(puzzle.size, grid, 3);
        if (d) return { input: { type: 'set', cell: d.cell, value: d.value }, cells: [d.cell], message: reason(puzzle.size, d) };
        const next = propagate(puzzle.size, grid);
        const cell = grid.findIndex((v, i) => !v && !next[i]);
        const at = cell >= 0 ? cell : grid.indexOf(0);
        return { answerOnly: true, input: { type: 'set', cell: at, value: answer[at] }, cells: [at], message: `${cellName(puzzle.size, at)}は ${digitOf(answer[at])} です` };
    },

    randomInput(puzzle, state, random) {
        const cell = randomInt(random, puzzle.givens.length);
        return { type: random() < 0.2 ? 'note' : 'set', cell, value: randomInt(random, 3) };
    },

    render
};

export default binaryGrid;
