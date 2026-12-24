/**
 * 磁石の向き（パズルの種類の定義。形は registry.js の先頭のコメント）
 */

import { randomInt } from '../../random.js';
import { generate, countSolutions, violations, nextDeduction, SPECS, PLUS, MINUS, NONE } from './logic.js';
import { render } from './render.js';
import { examples } from './examples.js';

const count = (puzzle) => puzzle.width * puzzle.height;
const isValues = (puzzle, values) => Array.isArray(values) && values.length === count(puzzle)
    && values.every((v, c) => Number.isInteger(v) && v >= 0 && v <= 3 && pairOk(v, values[puzzle.pairs[c]]));
const pairOk = (a, b) => (a === 0 ? b === 0 : a === NONE ? b === NONE : b === 3 - a);

// 空きは磁石なしとして、行と列の数と、となりの極を確かめる
function check(puzzle, state) {
    if (!isValues(puzzle, state?.values)) return { solved: false, errors: [] };
    const errors = violations(puzzle, state.values).cells;
    const filled = state.values.map(v => v || NONE);
    return { solved: !errors.length && !violations(puzzle, filled).cells.length, errors };
}

function applyInput(puzzle, state, input) {
    const { type, cell, value } = input ?? {};
    if (type !== 'set' || !Number.isInteger(cell) || cell < 0 || cell >= count(puzzle)) return state;
    if (!Number.isInteger(value) || value < 0 || value > 3 || state.values[cell] === value) return state;
    const values = state.values.slice();
    values[cell] = value;
    values[puzzle.pairs[cell]] = value === PLUS ? MINUS : value === MINUS ? PLUS : value;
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

const nameOf = (value) => (value === NONE ? '磁石なし' : value === PLUS ? '＋' : '−');

function hint(puzzle, state) {
    if (check(puzzle, state).solved) return null;
    const solution = solutionOf(puzzle);
    const { values } = state;
    const wrong = values.map((v, c) => c).filter(c => values[c] && values[c] !== solution[c]);
    const move = (cell, value, message, extra = {}) => ({ input: { type: 'set', cell, value }, cells: [cell, puzzle.pairs[cell]], message, ...extra });
    if (wrong.length) {
        const { cells, reason } = violations(puzzle, values);
        const cell = wrong.find(c => cells.includes(c));
        if (cell !== undefined) return move(cell, 0, `${reason}。この板を空きに戻します`);
        return move(wrong[0], 0, 'この板の入れ方は、答えと違います。空きに戻します', { answerOnly: true });
    }
    const found = nextDeduction(puzzle, values);
    if (found) {
        return move(found.cell, found.value, `${found.why}（このマスは${nameOf(found.value)}）`);
    }
    const cell = values.findIndex(v => !v);
    return move(cell, solution[cell], `このマスは${nameOf(solution[cell])}です`, { answerOnly: true });
}

export default {
    id: 'magnet-poles',
    name: '磁石の向き',
    rules: [
        '2マスの板の1枚ずつに、＋と−の磁石か、何もない板（磁石なし）を入れます。磁石は、片方が＋、もう片方が−です。',
        '同じ極どうし（＋と＋、−と−）は、縦や横に隣り合いません。斜めはかまいません。',
        '盤の上と左の数は、その列・行にある＋の数、下と右の数は−の数です。数がない所は、いくつでもかまいません。'
    ],
    controls: 'マスを押すたびに ＋ → − → 磁石なし（×） → 空き と変わり、同じ板のもう片方は自動で決まります。空きのままの板は、磁石なしとして数えます。',
    controlsShort: 'マスを押して ＋・−・× を切り替え',
    hintTarget: '次に決まる板',
    difficulties: { easy: '横4×縦5', normal: '6×6', hard: '横6×縦7' },
    cpuSecondsPerStep: 7,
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
    randomInput: (puzzle, state, random) => ({ type: 'set', cell: randomInt(random, count(puzzle)), value: randomInt(random, 4) }),
    render
};

export { SPECS };
