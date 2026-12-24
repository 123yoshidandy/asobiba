/**
 * 騎士の散歩（パズルの種類の定義。形は registry.js の先頭のコメント）
 */

import { randomInt } from '../../random.js';
import { generate, countSolutions, violations, nextDeduction, geometry, SPECS } from './logic.js';
import { render } from './render.js';
import { examples } from './examples.js';

const size = (puzzle) => puzzle.width * puzzle.height;
const last = (puzzle) => geometry(puzzle).count;
const isState = (puzzle, state) => Array.isArray(state?.values) && Array.isArray(state.notes)
    && state.values.length === size(puzzle) && state.notes.length === size(puzzle)
    && state.values.every((v, c) => Number.isInteger(v) && v >= 0 && v <= last(puzzle) && (!puzzle.givens[c] || v === puzzle.givens[c]) && (!v || !puzzle.holes.includes(c)))
    && state.notes.every(Array.isArray);

function check(puzzle, state) {
    if (!isState(puzzle, state)) return { solved: false, errors: [] };
    const errors = violations(puzzle, state.values).cells;
    return { solved: !errors.length && geometry(puzzle).cells.every(c => state.values[c]), errors };
}

function applyInput(puzzle, state, input) {
    const { type, cell, value } = input ?? {};
    if (!Number.isInteger(cell) || cell < 0 || cell >= size(puzzle) || puzzle.holes.includes(cell) || puzzle.givens[cell]) return state;
    if (!Number.isInteger(value) || value < 0 || value > last(puzzle)) return state;
    if (type === 'set') {
        if (state.values[cell] === value && !state.notes[cell].length) return state;
        const values = state.values.slice();
        const notes = state.notes.slice();
        values[cell] = value;
        notes[cell] = [];
        return { values, notes };
    }
    if (type === 'note' && value && !state.values[cell]) {
        const have = state.notes[cell];
        if (!have.includes(value) && have.length >= 4) return state;
        const notes = state.notes.slice();
        notes[cell] = have.includes(value) ? have.filter(v => v !== value) : [...have, value].sort((a, b) => a - b);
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

function reasonOf(found) {
    const { value, below, above, level, rule } = found;
    if (rule === 'trial') return `ほかの場所に ${value} を置くと、進めていくと行き詰まります。${value} はここです`;
    const around = [below, above].filter(Boolean).join(' と ');
    const why = level === 1 ? `${around} からの手数と、マスの市松の色を考えると` : `${value} の前後が騎士の動きでつながる場所を考えると`;
    return rule === 'number' ? `${why}、${value} を置けるのはここだけです` : `${why}、このマスに入るのは ${value} だけです`;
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
    if (found) return { ...move(found.cell, found.value, reasonOf(found)), cells: [found.cell, ...found.from] };
    const cell = geometry(puzzle).cells.find(c => !values[c]);
    return move(cell, solution[cell], `ここは ${solution[cell]} です`, { answerOnly: true });
}

export default {
    id: 'knight-walk',
    name: '騎士の散歩',
    rules: [
        '1 から最後の数まで順に、騎士（チェスのナイト）の動きでたどれるように、全部のマスに数字を入れます。どのマスも1度ずつです。',
        '騎士の動きは、縦に2マスと横に1マス、または横に2マスと縦に1マスです。あいだのマスは飛びこえます。',
        '最初から入っている数字は動かせません。1 と最後の数は、かならず見えています。'
    ],
    controls: '数字のマスを押すと次に置く数が決まり、置ける先に小さな丸が出ます。空きマスを押して置き、◀▶で置く数を変えます。「メモ」で下書き、置いた数は選んでもう一度押すか「消す」で消えます。',
    controlsShort: '数字を押して、次の数を置く',
    hintTarget: '次に決まるマス',
    difficulties: { easy: '5×5や変わった形', normal: '6×6', hard: '7×7' },
    cpuSecondsPerStep: 5,
    examples,
    generate,
    solve: (puzzle, limit = 2) => {
        const { count, solution } = countSolutions(puzzle, limit);
        return { count, solution: solution && { values: solution, notes: solution.map(() => []) } };
    },
    initialState: (puzzle) => ({ values: puzzle.givens.slice(), notes: puzzle.givens.map(() => []) }),
    applyInput,
    check,
    hint,
    randomInput: (puzzle, state, random) => ({ type: random() < 0.2 ? 'note' : 'set', cell: randomInt(random, size(puzzle)), value: randomInt(random, last(puzzle) + 1) }),
    render
};

export { SPECS };
