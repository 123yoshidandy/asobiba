/**
 * ドミノの区切り
 * 数字の並ぶ盤を2マスの牌に区切り、数字の組をちょうど1回ずつ作る。問題の形は logic.js の先頭
 * 状態：{ edges: [区切りの番号ごとに 0 空き・1 牌・2 ×] }
 * 入力：{ type: 'set', index, value: 0〜2 }
 * 光らせる番号（cells）は、区切りの番号
 */

import { generate, countSolutions, layout, pairOf, createBoard, place, remove, nextStep, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const isInt = (v, from, to) => Number.isInteger(v) && v >= from && v <= to;
const validPuzzle = (p) => isInt(p?.n, 1, 9) && Array.isArray(p.cells) && p.cells.length === (p.n + 1) * (p.n + 2) && p.cells.every(v => isInt(v, 0, p.n));
const validState = (p, s) => Array.isArray(s?.edges) && s.edges.length === layout(p.n).edges.length && s.edges.every(v => isInt(v, 0, 2));

// まちがい：マスが重なる牌と、同じ組の牌
export function conflicts(puzzle, edges) {
    const geo = layout(puzzle.n);
    const bad = new Set();
    const on = edges.map((v, e) => (v === 1 ? e : -1)).filter(e => e >= 0);
    on.forEach((e, k) => {
        for (const f of on.slice(k + 1)) {
            if (pairOf(puzzle, e) === pairOf(puzzle, f) || geo.edges[e].some(i => geo.edges[f].includes(i))) {
                bad.add(e);
                bad.add(f);
            }
        }
    });
    return [...bad];
}

const solutions = new Map();
function solutionOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutions.has(key)) {
        if (solutions.size > 20) solutions.delete(solutions.keys().next().value);
        solutions.set(key, countSolutions(puzzle, 1).solution);
    }
    return solutions.get(key);
}

const pairText = (puzzle, edge) => {
    const [a, b] = layout(puzzle.n).edges[edge].map(i => puzzle.cells[i]).sort((x, y) => x - y);
    return `「${a}-${b}」`;
};
const where = (puzzle, cell) => {
    const { w } = layout(puzzle.n);
    return `上から${Math.floor(cell / w) + 1}行目・左から${(cell % w) + 1}列目の「${puzzle.cells[cell]}」`;
};

function messageOf(puzzle, step, edge) {
    if (step.type === 'place') {
        return step.rule === 'cell'
            ? `${where(puzzle, step.cell)}は、区切れる相手が1つだけです`
            : `${pairText(puzzle, edge)}の牌を置ける場所は、ここだけです`;
    }
    const x = 'ここは区切れません（×）。';
    if (step.rule === 'taken') return `${x}${where(puzzle, step.cell)}がどちらに区切っても同じ組になるので、${pairText(puzzle, edge)}はそちらで使います`;
    if (step.rule === 'held') return `${x}そのマスは、ほかの場所に置けない組が使います`;
    const why = { cell: '相手のないマスができる', pair: 'どこにも置けない組ができる', parity: '残りのマスが奇数の塊に分かれる' }[step.why];
    return `${x}ここを牌にすると、${why}ためです`;
}

const dominoLines = {
    id: 'domino-lines',
    name: 'ドミノの区切り',
    rules: [
        '数字の並ぶ盤を、隣り合う2マスの牌に区切ります。どのマスも、ちょうど1つの牌に入ります。',
        '牌の数字の組（0-0、0-1、1-1 など）は、どれもちょうど1回ずつ出ます。数字の順は区別しません。',
        '全部のマスが牌になり、同じ組の牌がなければ完成です。'
    ],
    controls: 'マスの境目を押すたびに、牌 → ×（区切らない）→ 空き と切り替わります。隣のマスへなぞっても牌を置けます。下の組の表を押すと、その組を置ける場所が光ります。',
    controlsShort: '境目を押すか、なぞって区切る',
    hintTarget: '次に区切る所か、×を付ける所',
    difficulties: { easy: '0〜3の10牌', normal: '0〜5の21牌', hard: '0〜6の28牌' },
    cpuSecondsPerStep: 4,
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = countSolutions(puzzle, limit);
        if (!solution) return { count, solution: null };
        const edges = Array(layout(puzzle.n).edges.length).fill(0);
        solution.forEach(e => { edges[e] = 1; });
        return { count, solution: { edges } };
    },

    initialState: (puzzle) => ({ edges: Array(layout(puzzle.n).edges.length).fill(0) }),

    applyInput(puzzle, state, input) {
        const { index, value } = input ?? {};
        if (input?.type !== 'set' || !isInt(index, 0, state.edges.length - 1) || !isInt(value, 0, 2) || state.edges[index] === value) return state;
        const geo = layout(puzzle.n);
        // 牌を置くと、同じマスを使う前の牌は外れる
        const edges = state.edges.map((v, e) => (value === 1 && v === 1 && geo.edges[e].some(i => geo.edges[index].includes(i)) ? 0 : v));
        edges[index] = value;
        return { edges };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const errors = conflicts(puzzle, state.edges);
        const solved = !errors.length && state.edges.filter(v => v === 1).length === layout(puzzle.n).pairs;
        return { solved, errors };
    },

    // 次の一手：違う印を直す → 今の印から推理して、置く所か × を付ける所を示す
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || dominoLines.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const truth = new Set(answer);
        const set = (index, value, message, extra = {}) => ({ input: { type: 'set', index, value }, cells: [index], message, ...extra });
        const wrong = state.edges.findIndex((v, e) => (v === 1 && !truth.has(e)) || (v === 2 && truth.has(e)));
        if (wrong >= 0) return set(wrong, 0, `この${state.edges[wrong] === 1 ? '牌' : '×'}は違います。消しましょう`, { answerOnly: true });
        const board = createBoard(puzzle);
        state.edges.forEach((v, e) => { if (v === 1) place(board, e); });
        state.edges.forEach((v, e) => { if (v === 2) remove(board, e); });
        const step = nextStep(board, 1) ?? nextStep(board, 2) ?? nextStep(board, 3);
        if (step) {
            const edge = step.type === 'place' ? step.edge : step.edges[0];
            return set(edge, step.type === 'place' ? 1 : 2, messageOf(puzzle, step, edge));
        }
        const rest = answer.find(e => state.edges[e] !== 1);
        return rest === undefined ? null : set(rest, 1, `ここは${pairText(puzzle, rest)}の牌です`, { answerOnly: true });
    },

    randomInput(puzzle, state, random) {
        return { type: 'set', index: randomInt(random, state.edges.length), value: randomInt(random, 3) };
    },

    render
};

export { SPECS };
export default dominoLines;
