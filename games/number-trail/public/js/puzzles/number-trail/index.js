/**
 * 数字の道
 * 1 から最後の数まで、縦・横・斜めのとなりへ順につなぐ。いくつかの数字だけが見えている
 * 問題・状態・入力の形は logic.js の先頭。理屈だけで解ける問題だけを作るので、解は1つ
 */

import { generate, countSolutions, violations, nextDeduction, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 3 && size <= 8
        && Array.isArray(puzzle.givens) && puzzle.givens.length === size * size && puzzle.givens.every(g => Number.isInteger(g) && g >= 0 && g <= size * size);
};
const validState = (puzzle, state) => {
    const n = puzzle.size * puzzle.size;
    const number = v => Number.isInteger(v) && v >= 0 && v <= n;
    return Array.isArray(state?.values) && state.values.length === n && Array.isArray(state.notes) && state.notes.length === n
        && state.values.every(number) && state.notes.every(list => Array.isArray(list) && list.every(number));
};

const cache = new Map();
function solutionOf(puzzle) {
    const key = puzzle.givens.join(',');
    if (!cache.has(key)) {
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        cache.set(key, countSolutions(puzzle, 1).solution);
    }
    return cache.get(key);
}

const cellName = (size, cell) => `上から${Math.floor(cell / size) + 1}行目・左から${(cell % size) + 1}列目`;

function reason(d) {
    const { value: k, below: a, above: b } = d;
    const steps = [a ? `${a} から ${k - a} 歩以内` : '', b ? `${b} まで ${b - k} 歩以内` : ''].filter(Boolean).join('、');
    if (d.rule === 'number') {
        return d.level === 1
            ? `${k} を置けるのは、${steps}の空きマス。それはここだけです`
            : `${steps}で、前後の数へ1歩ずつ道がつながる場所を考えると、${k} を置けるのはここだけです`;
    }
    return d.level === 1
        ? `このマスは、ほかの数だと前後の数字から歩数が届きません。入るのは ${k} だけです`
        : `道が1歩ずつつながるように考えると、このマスに入る数は ${k} だけです`;
}

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;

const numberTrail = {
    id: 'number-trail',
    name: '数字の道',
    rules: [
        'すべてのマスに数字を入れて、1 から最後の数（5×5 なら 25）まで、1本の道でつなぎます。同じ数は1回だけです。',
        '次の数は、いまの数のとなりのマスに置きます。縦・横だけでなく、斜めもとなりです。道は交差してもかまいません。',
        '色のついたマスは、はじめから見えている数字で、動かせません。1 と最後の数は必ず見えています。答えは1つに決まります。'
    ],
    controls: '数字のマスを押すと、次に置く数が決まります。空きマスを押すか、数字からなぞると置けます。◀▶で置く数を変え、「メモ」で小さく下書きします。置いた数字は、もう一度押すと消えます。',
    controlsShort: '数字から、となりのマスへ順につなぐ',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: `${sizeLabel('hard')}（数字が少なめ）` },
    cpuSecondsPerStep: 3,
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = countSolutions(puzzle, limit);
        return { count, solution: solution ? { values: solution.slice(), notes: solution.map(() => []) } : null };
    },

    initialState: (puzzle) => ({ values: puzzle.givens.slice(), notes: puzzle.givens.map(() => []) }),

    applyInput(puzzle, state, input) {
        if (!input || (input.type !== 'set' && input.type !== 'note')) return state;
        const { cell, value } = input;
        const n = puzzle.givens.length;
        if (!Number.isInteger(cell) || cell < 0 || cell >= n || puzzle.givens[cell]) return state;
        if (!Number.isInteger(value) || value < 0 || value > n) return state;
        const notes = state.notes.slice();
        if (input.type === 'note') {
            if (!value || state.values[cell]) return state;
            // メモは1マスに4つまで
            notes[cell] = notes[cell].includes(value) ? notes[cell].filter(v => v !== value) : [...notes[cell], value].sort((a, b) => a - b).slice(0, 4);
            return { values: state.values, notes };
        }
        if (state.values[cell] === value && !notes[cell].length) return state;
        const values = state.values.slice();
        values[cell] = value;
        notes[cell] = [];
        return { values, notes };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const values = state.values.map((v, i) => puzzle.givens[i] || v);
        const { cells } = violations(puzzle.size, values);
        return { solved: !cells.length && values.every(Boolean), errors: cells.filter(c => !puzzle.givens[c]) };
    },

    // 次の一手：まちがいがあれば消す。なければ、理屈で決まる数を理由つきで示す
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || numberTrail.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const wrong = state.values.findIndex((v, i) => v && !puzzle.givens[i] && v !== answer[i]);
        if (wrong >= 0) return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: `この ${state.values[wrong]} はちがいます。消しましょう` };
        const grid = state.values.map((v, i) => puzzle.givens[i] || v);
        const d = nextDeduction(puzzle.size, grid, 2);
        if (d) return { input: { type: 'set', cell: d.cell, value: d.value }, cells: [d.cell, ...d.from], message: reason(d) };
        const cell = grid.indexOf(0);
        return { answerOnly: true, input: { type: 'set', cell, value: answer[cell] }, cells: [cell], message: `${cellName(puzzle.size, cell)}は ${answer[cell]} です` };
    },

    randomInput(puzzle, state, random) {
        const n = puzzle.givens.length;
        return { type: random() < 0.2 ? 'note' : 'set', cell: randomInt(random, n), value: randomInt(random, n + 1) };
    },

    render
};

export default numberTrail;
