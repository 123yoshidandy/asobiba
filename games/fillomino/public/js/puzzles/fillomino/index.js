/**
 * フィルオミノ（Fillomino）
 * 空きのマスに数字を入れて、同じ数字が縦横につながったかたまりの大きさが、その数字と同じになるようにする
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5（数字 1〜5）、ふつうは 7×7（1〜6）、むずかしいは 9×9（1〜9）
 * ステージは、難しさごとに10面（stages.js）
 */

import { generate, countSolutions, solutionCells, judge, simpleDeduction, components, geometry, cellName, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    const max = puzzle?.max;
    return Number.isInteger(size) && size >= 2 && size <= 12 && Number.isInteger(max) && max >= 2 && max <= 9
        && Array.isArray(puzzle.grid) && puzzle.grid.length === size * size
        && puzzle.grid.every(g => Number.isInteger(g) && g >= 0 && g <= max);
};
const validState = (puzzle, state) => Array.isArray(state?.cells) && state.cells.length === puzzle.grid.length
    && state.cells.every((v, i) => Number.isInteger(v) && v >= 0 && v <= puzzle.max && (puzzle.grid[i] === 0 || v === puzzle.grid[i]));

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}（数字 1〜${SPECS[difficulty].max}）`;

const fillomino = {
    id: 'fillomino',
    name: 'フィルオミノ',
    rules: [
        '空いているマスに数字を入れます。同じ数字が縦か横につながったかたまりの大きさが、その数字と同じになるようにします（1 は1マスだけ、3 は3マスのかたまり、5 は5マスのかたまり）。',
        '最初から書いてある数字（ヒント）は、変えられません。ヒントの数字も、かたまりの一部です。',
        '同じ数字のかたまりが、となりあって1つにつながってしまってはいけません。たとえば 3 のかたまりのとなりに 3 を置くと、大きさが 3 を超えてしまいます。',
        '全部のマスが埋まって、どのかたまりも数字と同じ大きさになれば完成です。答えは1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: '下の数字ボタンで、書き込む数字を選びます。マスを押すとその数字が入り、同じ数字のマスをもう一度押すと消えます。なぞると続けて書けます。「消す」を選ぶと、押したマスを空きにできます。',
    controlsShort: '下で数字を選び、マスを押すかなぞる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.3,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, cells } = countSolutions(puzzle, limit);
        return { count, solution: cells ? { cells } : null };
    },

    initialState: (puzzle) => ({ cells: puzzle.grid.slice() }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'set') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.grid.length) return state;
        if (!Number.isInteger(value) || value < 0 || value > puzzle.max) return state;
        if (puzzle.grid[cell] !== 0 || state.cells[cell] === value) return state;
        const cells = state.cells.slice();
        cells[cell] = value;
        return { cells };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { solved, errors } = judge(puzzle, state);
        return { solved, errors };
    },

    // 次の一手：答えとちがう数字があれば消す。なければ、理屈で決まるマスを理由つきで示す（決まらなければ、答えの1マスを示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || fillomino.check(puzzle, state).solved) return null;
        const answer = solutionCells(puzzle);
        if (!answer) return null;
        const wrong = state.cells.findIndex((v, i) => v !== 0 && v !== answer[i]);
        if (wrong >= 0) {
            return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: `この ${state.cells[wrong]} はちがいます。消しましょう` };
        }
        const pick = simpleDeduction(puzzle, state.cells);
        if (pick) {
            const message = pick.rule === 'forced'
                ? `この ${pick.value} のかたまりは、あと${pick.need}マス足りません。広げられるマスは、ここ1つだけです。だから、ここも ${pick.value} です`
                : `となりに完成したかたまりがあって、つなげてはいけない数字が出てきます。それを除くと、ここに入れられるのは ${pick.value} だけです`;
            return { input: { type: 'set', cell: pick.cell, value: pick.value }, cells: [pick.cell, ...pick.from], message };
        }
        // 理屈では決まらない：広げ終わっていないかたまりのとなりの、答えの1マスを示す
        const { size } = puzzle;
        const { neighbors } = geometry(size);
        const { comp, sizes, values } = components(size, state.cells);
        const empties = state.cells.map((v, i) => (v === 0 ? i : -1)).filter(i => i >= 0);
        const next = empties.find(i => neighbors[i].some(nb => comp[nb] >= 0 && sizes[comp[nb]] < values[comp[nb]] && answer[i] === values[comp[nb]]))
            ?? empties.find(i => neighbors[i].some(nb => state.cells[nb] !== 0)) ?? empties[0];
        return {
            input: { type: 'set', cell: next, value: answer[next] },
            cells: [next],
            message: `${cellName(size, next)}は ${answer[next]} です。まわりのかたまりがどこまで広がれるかを考えると、ここに入る数字が決まります`
        };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'set', cell: randomInt(random, puzzle.grid.length), value: randomInt(random, puzzle.max + 1) };
    },

    render
};

export default fillomino;
