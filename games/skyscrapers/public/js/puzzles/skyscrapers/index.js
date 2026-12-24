/**
 * ビルの見える数
 * 各行・各列に 1〜n の高さのビルを1つずつ。外の数字は、そこから見えるビルの数
 * 問題・状態・入力の形は logic.js の先頭。理屈だけで解ける問題だけを作るので、解は1つ
 */

import { generate, countSolutions, violations, nextDeduction, isPark, tallestOf, variantSeed, variantOfSeed, SPECS, SIDES } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 3 && size <= 7
        && Array.isArray(puzzle.givens) && puzzle.givens.length === size * size && puzzle.givens.every(g => Number.isInteger(g) && g >= 0 && g <= size)
        && SIDES.every(side => Array.isArray(puzzle.clues?.[side]) && puzzle.clues[side].length === size
            && puzzle.clues[side].every(c => Number.isInteger(c) && c >= 0 && c <= size));
};
const validState = (puzzle, state) => {
    const n = puzzle.size * puzzle.size;
    return Array.isArray(state?.values) && state.values.length === n && Array.isArray(state.notes) && state.notes.length === n
        && state.values.every(v => Number.isInteger(v) && v >= 0 && v <= puzzle.size) && state.notes.every(v => Number.isInteger(v) && v >= 0);
};

const cache = new Map();
function solutionOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!cache.has(key)) {
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        cache.set(key, countSolutions(puzzle, 1).solution);
    }
    return cache.get(key);
}

const SIDE_NAMES = { top: '上', bottom: '下', left: '左', right: '右' };
const lineName = (unit) => (unit.kind === 'row' ? `上から${unit.index + 1}行目` : `左から${unit.index + 1}列目`);
const cellName = (size, cell) => `上から${Math.floor(cell / size) + 1}行目・左から${(cell % size) + 1}列目`;

// 理由の文：マスの候補を減らした手がかりから、いちばん分かりやすいものを選ぶ
const valueName = (puzzle, v) => (isPark(puzzle) && v === puzzle.size ? '空き地' : String(v));

function reason(puzzle, d) {
    const n = tallestOf(puzzle);
    const value = valueName(puzzle, d.value);
    const one = d.events.find(e => e.type === 'one');
    if (d.rule === 'naked' && one) return `${SIDE_NAMES[one.side]}の数字が 1 なので、1棟しか見えません。いちばん手前は、いちばん高い ${n} です${isPark(puzzle) ? '（空き地ではないと分かっています）' : ''}`;
    const line = d.events.filter(e => e.type === 'line').at(-1);
    if (line) {
        const sides = [line.a ? `${SIDE_NAMES[line.unit.a]}の ${line.a}` : '', line.b ? `${SIDE_NAMES[line.unit.b]}の ${line.b}` : ''].filter(Boolean).join(' と ');
        const why = sides ? `外の数字（${sides}）に合う並べ方` : '入れられる数字を組み合わせた並べ方';
        return d.rule === 'naked'
            ? `${lineName(line.unit)}の${why}を調べると、ここに入るのは ${value} だけです`
            : `${lineName(line.unit)}の${why}を調べると、${lineName(d.unit)}で ${value} が入れるのはここだけになります`;
    }
    const bound = d.events.find(e => e.type === 'bound');
    if (bound) {
        const text = `${SIDE_NAMES[bound.side]}の ${bound.clue} 棟を見せるには、手前に高いビルを置けません`;
        return d.rule === 'naked' ? `${text}。ここに入るのは ${value} だけです` : `${text}。${lineName(d.unit)}で ${value} が入れるのは、ここだけです`;
    }
    return d.rule === 'naked'
        ? `同じ行と列にある数字をのぞくと、ここに入るのは ${value} だけです`
        : `${lineName(d.unit)}で ${value} が入れるのは、このマスだけです`;
}

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;

const skyscrapers = {
    id: 'skyscrapers',
    name: 'ビルの見える数',
    rules: [
        'マスの数字はビルの高さです。どの行・どの列にも、1 から盤の大きさまでの高さを1つずつ入れます（4×4 なら 1〜4）。',
        '外の数字は、そこから行や列をのぞいたときに見えるビルの数です。高いビルの後ろにある低いビルは、隠れて見えません。',
        '外の数字がないところは、何棟見えてもかまいません。色のついたマスは、はじめから入っている数字です。答えは1つに決まります。',
        'タイトル画面の「盤」で「空き地」を選ぶと、どの行・列にも空き地が1つずつ入り、ビルの高さは 1 から（盤の大きさ − 1）までになります（5×5 なら 1〜4 と空き地）。空き地は数に入らず、後ろのビルを隠しません。'
    ],
    controls: 'マスを押して選び、下の数字のボタンで入れます。「メモ」で候補を小さく書き、「消す」で消します。外の数字を押すと、その意味が出ます。',
    controlsShort: 'マスを選び、下の数字で入れる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: `${sizeLabel('hard')}（手がかりが少なめ）` },
    cpuSecondsPerStep: 4,
    examples,

    variants: {
        label: '盤',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'park', label: '空き地' }],
        seed: variantSeed,
        of: variantOfSeed
    },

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
        if (!Number.isInteger(value) || value < 0 || value > puzzle.size) return state;
        if (input.type === 'note') {
            if (value === 0 || state.values[cell]) return state;
            const notes = state.notes.slice();
            notes[cell] ^= 1 << value;
            return { values: state.values, notes };
        }
        if (state.values[cell] === value && !state.notes[cell]) return state;
        const values = state.values.slice();
        values[cell] = value;
        const notes = state.notes.slice();
        notes[cell] = 0;
        // 書いた数字は、同じ行・列のメモから外す
        if (value) {
            const n = puzzle.size;
            for (let i = 0; i < n; i++) {
                notes[Math.floor(cell / n) * n + i] &= ~(1 << value);
                notes[i * n + (cell % n)] &= ~(1 << value);
            }
        }
        return { values, notes };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const values = state.values.map((v, i) => puzzle.givens[i] || v);
        const { cells } = violations(puzzle, values);
        return { solved: !cells.length && values.every(Boolean), errors: cells.filter(c => !puzzle.givens[c]) };
    },

    // 次の一手：まちがいがあれば消す。なければ、理屈で決まるマスを理由つきで示す
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || skyscrapers.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const wrong = state.values.findIndex((v, i) => v && !puzzle.givens[i] && v !== answer[i]);
        if (wrong >= 0) return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: 'この数字はちがいます。消しましょう' };
        const grid = state.values.map((v, i) => puzzle.givens[i] || v);
        const d = nextDeduction(puzzle, grid, 2);
        if (d) return { input: { type: 'set', cell: d.cell, value: d.value }, cells: [d.cell], message: reason(puzzle, d) };
        const cell = grid.indexOf(0);
        return { answerOnly: true, input: { type: 'set', cell, value: answer[cell] }, cells: [cell], message: `${cellName(puzzle.size, cell)}は ${valueName(puzzle, answer[cell])} です` };
    },

    randomInput(puzzle, state, random) {
        const cell = randomInt(random, puzzle.givens.length);
        if (random() < 0.2) return { type: 'note', cell, value: 1 + randomInt(random, puzzle.size) };
        return { type: 'set', cell, value: randomInt(random, puzzle.size + 1) };
    },

    render
};

export default skyscrapers;
