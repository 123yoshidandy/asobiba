/**
 * 鏡と宝石
 * 決まった枚数の鏡を置いて、端から入る光をすべての宝石に通す。問題の形は logic.js の先頭
 * 状態：{ cells: [マスごとに 0〜4] }。入力：{ type: 'set', index, value: 0〜4 }
 * 光らせる番号（cells）は、マスの番号
 */

import { generate, solveCells, trace, isSplitter, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const isInt = (v, from, to) => Number.isInteger(v) && v >= from && v <= to;
const validPuzzle = (p) => isInt(p?.size, 2, 9) && isInt(p.source?.cell, 0, p.size * p.size - 1) && isInt(p.source.dir, 0, 3)
    && [p.gems, p.walls].every(list => Array.isArray(list) && list.every(i => isInt(i, 0, p.size * p.size - 1)))
    && isInt(p.mirrors, 0, 20) && isInt(p.splitters, 0, 20);
const validState = (p, s) => Array.isArray(s?.cells) && s.cells.length === p.size * p.size && s.cells.every(v => isInt(v, 0, 4));
const blocked = (p, i) => p.gems.includes(i) || p.walls.includes(i);

export const counts = (cells) => ({ mirrors: cells.filter(v => v === 1 || v === 2).length, splitters: cells.filter(isSplitter).length });

const solutions = new Map();
function solutionOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutions.has(key)) {
        if (solutions.size > 20) solutions.delete(solutions.keys().next().value);
        solutions.set(key, solveCells(puzzle, 1, Infinity).solution);
    }
    return solutions.get(key);
}

const NAMES = ['', '／の鏡', '＼の鏡', '分かれる鏡（／）', '分かれる鏡（＼）'];

const mirrorLight = {
    id: 'mirror-light',
    name: '鏡と宝石',
    rules: [
        '盤の端から光が入り、まっすぐ進みます。鏡に当たると直角に曲がり、壁で止まります。宝石は通り抜けます。',
        '決まった枚数の鏡をぜんぶ置いて、すべての宝石に光を通します。どの鏡にも光が当たるように置きます。',
        '分かれる鏡（むずかしい）は、まっすぐ進む光と、曲がる光の2本に分けます。'
    ],
    controls: '空いたマスを押すたびに、／ → ＼ → 空き と切り替わります（分かれる鏡がある問題では、そのあとに分かれる鏡の／と＼）。光の道は、置いたとたんに変わります。',
    controlsShort: '押すと ／ → ＼ → 空き',
    hintTarget: '次に鏡を置く所か、外す所',
    difficulties: { easy: '5×5・鏡3枚', normal: '6×6・鏡4枚', hard: '7×7・鏡4枚と分かれる鏡1枚' },
    cpuSecondsPerStep: 24,
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = solveCells(puzzle, limit, Infinity);
        return { count, solution: solution ? { cells: solution } : null };
    },

    initialState: (puzzle) => ({ cells: Array(puzzle.size * puzzle.size).fill(0) }),

    applyInput(puzzle, state, input) {
        const { index, value } = input ?? {};
        if (input?.type !== 'set' || !isInt(index, 0, state.cells.length - 1) || !isInt(value, 0, 4) || state.cells[index] === value || blocked(puzzle, index)) return state;
        return { cells: state.cells.map((v, i) => (i === index ? value : v)) };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const used = counts(state.cells);
        const errors = [];
        state.cells.forEach((v, i) => {
            if (!v) return;
            if (blocked(puzzle, i) || (isSplitter(v) ? used.splitters > puzzle.splitters : used.mirrors > puzzle.mirrors)) errors.push(i);
        });
        const { lit } = trace(puzzle, state.cells);
        const solved = !errors.length && used.mirrors === puzzle.mirrors && used.splitters === puzzle.splitters
            && puzzle.gems.every(g => lit.has(g)) && state.cells.every((v, i) => !v || lit.has(i));
        return { solved, errors };
    },

    // 次の一手：答えと違う鏡を外す → 今の光の道で、次に当たる鏡を置く（答えは1つなので、ほかの置き方では通せない）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || mirrorLight.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const set = (index, value, message, extra = {}) => ({ input: { type: 'set', index, value }, cells: [index], message, ...extra });
        const wrong = state.cells.findIndex((v, i) => v && v !== answer[i]);
        if (wrong >= 0) return set(wrong, 0, `この${NAMES[state.cells[wrong]]}は、宝石を全部通す置き方に合いません。外しましょう`);
        const next = trace(puzzle, answer).order.find(i => !state.cells[i]);
        if (next === undefined) return null;
        const reached = trace(puzzle, state.cells).lit.has(next);
        return set(next, answer[next], `${reached ? '光が通っているこのマスに' : 'このマスに'}${NAMES[answer[next]]}を置きます。宝石を全部通せる置き方は、1つだけです`);
    },

    randomInput(puzzle, state, random) {
        return { type: 'set', index: randomInt(random, state.cells.length), value: randomInt(random, 5) };
    },

    render
};

export { SPECS };
export default mirrorLight;
