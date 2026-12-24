/**
 * 白丸と黒丸（パズルの種類の定義。形は registry.js の先頭のコメント）
 */

import { randomInt } from '../../random.js';
import { generate, countSolutions, violations, nextDeduction, SPECS } from './logic.js';
import { render } from './render.js';
import { examples } from './examples.js';

const count = (puzzle) => puzzle.size ** 2;
const isState = (puzzle, state) => Array.isArray(state?.values) && Array.isArray(state.notes)
    && state.values.length === count(puzzle) && state.notes.length === count(puzzle)
    && state.values.every((v, c) => Number.isInteger(v) && v >= 0 && v <= puzzle.size && (!puzzle.givens[c] || v === puzzle.givens[c]))
    && state.notes.every(Array.isArray);

function check(puzzle, state) {
    if (!isState(puzzle, state)) return { solved: false, errors: [] };
    const errors = violations(puzzle, state.values).cells;
    return { solved: !errors.length && state.values.every(Boolean), errors };
}

function applyInput(puzzle, state, input) {
    const { type, cell, value } = input ?? {};
    if (!Number.isInteger(cell) || cell < 0 || cell >= count(puzzle) || puzzle.givens[cell]) return state;
    if (!Number.isInteger(value) || value < 0 || value > puzzle.size) return state;
    if (type === 'set') {
        if (state.values[cell] === value && !state.notes[cell].length) return state;
        const values = state.values.slice();
        const notes = state.notes.slice();
        values[cell] = value;
        notes[cell] = [];
        return { values, notes };
    }
    if (type === 'note' && value && !state.values[cell]) {
        const notes = state.notes.slice();
        notes[cell] = notes[cell].includes(value) ? notes[cell].filter(v => v !== value) : [...notes[cell], value].sort((a, b) => a - b);
        return { values: state.values, notes };
    }
    return state;
}

const solutions = new Map();
function solutionOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutions.has(key)) {
        if (solutions.size > 20) solutions.clear();
        solutions.set(key, countSolutions(puzzle, 1).solution);
    }
    return solutions.get(key);
}

function hint(puzzle, state) {
    if (check(puzzle, state).solved) return null;
    const solution = solutionOf(puzzle);
    const { values } = state;
    const wrong = values.map((v, c) => c).filter(c => values[c] && values[c] !== solution[c]);
    const move = (cell, value, message, extra = {}) => ({ input: { type: 'set', cell, value }, cells: [cell], message, ...extra });
    if (wrong.length) {
        const { cells, reason } = violations(puzzle, values);
        const cell = wrong.find(c => cells.includes(c));
        if (cell !== undefined) return move(cell, 0, `${reason}。この数を消します`);
        return move(wrong[0], 0, 'この数は、答えと違います。消します', { answerOnly: true });
    }
    const found = nextDeduction(puzzle, values);
    if (found) return move(found.cell, found.value, `${found.why}（${found.value}）`);
    const cell = values.findIndex(v => !v);
    return move(cell, solution[cell], `ここは ${solution[cell]} です`, { answerOnly: true });
}

export default {
    id: 'dot-numbers',
    name: '白丸と黒丸',
    rules: [
        '行にも列にも、1 からマスの数（4×4なら 4）までの数字が、1つずつ入ります。',
        '白丸（○）をはさむ2マスは、数の差が 1 です。',
        '黒丸（●）をはさむ2マスは、片方がもう片方の 2倍です。1 と 2 のあいだは、白丸のことも黒丸のこともあります。',
        '丸がない所は、差が 1 でもなく、2倍でもありません。'
    ],
    controls: 'マスを押して選び、下の数字を押して入れます。「メモ」で小さく下書きができ、同じ数字をもう一度押すか「消す」で消えます。',
    controlsShort: 'マスを選んで、下の数字で入力',
    hintTarget: '次に決まるマス',
    difficulties: { easy: '4×4', normal: '5×5', hard: '6×6' },
    cpuSecondsPerStep: 5,
    examples,
    generate,
    solve: (puzzle, limit = 2) => {
        const { count: n, solution } = countSolutions(puzzle, limit);
        return { count: n, solution: solution && { values: solution, notes: solution.map(() => []) } };
    },
    initialState: (puzzle) => ({ values: puzzle.givens.slice(), notes: puzzle.givens.map(() => []) }),
    applyInput,
    check,
    hint,
    randomInput: (puzzle, state, random) => ({ type: random() < 0.2 ? 'note' : 'set', cell: randomInt(random, count(puzzle)), value: randomInt(random, puzzle.size + 1) }),
    render
};

export { SPECS };
