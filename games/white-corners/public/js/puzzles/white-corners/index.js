/**
 * 三角と白い四角（パズルの種類の定義。形は registry.js の先頭のコメント）
 */

import { randomInt } from '../../random.js';
import { generate, countSolutions, violations, nextDeduction, SPECS, WHITE, DOT, CORNERS } from './logic.js';
import { render } from './render.js';
import { examples } from './examples.js';

const count = (puzzle) => puzzle.width * puzzle.height;
const isValues = (puzzle, values) => Array.isArray(values) && values.length === count(puzzle)
    && values.every((v, c) => Number.isInteger(v) && v >= 0 && v <= DOT && (puzzle.cells[c] === WHITE || v === 0));

// 解けたかは、まだのマスを白として見る。まちがいは、決めたマスだけで言えるもの
function check(puzzle, state) {
    if (!isValues(puzzle, state?.values)) return { solved: false, errors: [] };
    const solved = !violations(puzzle, state.values, true).cells.length;
    return { solved, errors: solved ? [] : violations(puzzle, state.values).cells };
}

function applyInput(puzzle, state, input) {
    const { type, cell, value } = input ?? {};
    if (type !== 'set' || !Number.isInteger(cell) || cell < 0 || cell >= count(puzzle) || puzzle.cells[cell] !== WHITE) return state;
    if (!Number.isInteger(value) || value < 0 || value > DOT || state.values[cell] === value) return state;
    const values = state.values.slice();
    values[cell] = value;
    return { values };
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

const nameOf = (value) => (value === DOT ? '白' : `${CORNERS[value]}が黒い三角`);

function hint(puzzle, state) {
    if (check(puzzle, state).solved) return null;
    const solution = solutionOf(puzzle);
    const { values } = state;
    const wrong = values.map((v, c) => c).filter(c => values[c] && values[c] !== solution[c]);
    const move = (cell, value, message, extra = {}) => ({ input: { type: 'set', cell, value }, cells: [cell], message, ...extra });
    if (wrong.length) {
        const { cells, reason } = violations(puzzle, values);
        const cell = wrong.find(c => cells.includes(c));
        if (cell !== undefined) return move(cell, 0, `${reason}。このマスを戻します`);
        return move(wrong[0], 0, 'このマスは、答えと違います。戻します', { answerOnly: true });
    }
    const found = nextDeduction(puzzle, values);
    if (found) return move(found.cell, found.value, `${found.why}（${nameOf(found.value)}）`);
    const cell = values.findIndex((v, c) => puzzle.cells[c] === WHITE && !v);
    return move(cell, solution[cell], `ここは${nameOf(solution[cell])}です`, { answerOnly: true });
}

export default {
    id: 'white-corners',
    name: '三角と白い四角',
    rules: [
        '白いマスには、直角三角形（マスの半分を黒く塗る形。向きは4つ）を置くか、白いままにします。',
        '残った白い部分は、どれも長方形（正方形も）にします。斜め45度に傾いた長方形もかまいません。へこんだ角や、とがった角ができてはいけません。',
        '数字のある黒いマスは、縦と横で隣り合う三角の数です。数字のない黒いマスは、いくつでもかまいません。'
    ],
    controls: 'マスの四すみの近くを押すと、その角が黒い三角になります。まん中を押すと「白」の印（・）です。同じ所をもう一度押すと消えます。印のないマスは、白として数えます。',
    controlsShort: '角で三角、まん中で白の印',
    hintTarget: '次に決まるマス',
    difficulties: { easy: '5×5', normal: '7×7', hard: '8×8' },
    cpuSecondsPerStep: 3,
    examples,
    generate,
    solve: (puzzle, limit = 2) => {
        const { count: n, solution } = countSolutions(puzzle, limit);
        return { count: n, solution: solution && { values: solution } };
    },
    initialState: (puzzle) => ({ values: new Array(count(puzzle)).fill(0) }),
    applyInput,
    check,
    hint,
    randomInput: (puzzle, state, random) => ({ type: 'set', cell: randomInt(random, count(puzzle)), value: randomInt(random, DOT + 1) }),
    render
};

export { SPECS };
