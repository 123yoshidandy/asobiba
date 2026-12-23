/**
 * インヤン（Yin-Yang）
 * 盤のマスを、すべて白か黒に塗る。(1) 白は全部、縦横につながる (2) 黒も全部、縦横につながる (3) 2×2 が全部同じ色になってはいけない
 * 一部のマスは、最初から白か黒が入っている（ヒントのマス。動かせない）
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5、ふつうは 7×7、むずかしいは 9×9
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionOf, judge, validPuzzle, validState, colorsOf, directDeductions, lookaheadDeduction,
    colorName, otherColor, SPECS, UNK, WHITE, BLACK
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(item) {
    const color = colorName(item.value);
    const other = colorName(otherColor(item.value));
    switch (item.rule) {
        case 'square':
            return `この 2×2 は、ほかの3マスがすべて${other}です。ここも${other}にすると、2×2 が全部${other}になってしまいます。だからここは${color}です`;
        case 'orphan':
            return `ここを${other}にしても、ほかの${other}とつながれません（まわりを${color}に囲まれています）。${other}は全部つながるので、ここは${color}です`;
        case 'cut':
            return `ここを${other}にすると、${color}のマスが2つに分かれて、つながらなくなります。だからここは${color}です`;
        default:
            return '';
    }
}
const lookaheadMessage = (item) => {
    const why = { square: '2×2 が同じ色になって', split: '白か黒がつながらなくなって' }[item.kind] ?? '矛盾して';
    return `ここを${colorName(otherColor(item.value))}だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは${colorName(item.value)}です`;
};

const yinYang = {
    id: 'yin-yang',
    name: 'インヤン',
    rules: [
        '盤のすべてのマスを、白か黒に塗ります。最初から白か黒が入っているマス（○・●の印があるマス）は、そのままです。次の3つを守ります。',
        '(1) 白いマスは、全部が縦横につながって、1つのかたまりになります。',
        '(2) 黒いマスも、全部が縦横につながって、1つのかたまりになります。',
        '(3) 2×2 の4マスが、全部同じ色になってはいけません。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「白」→「黒」→「空き」の順に切り替わります。最初から色が入っているマスは動かせません。',
    controlsShort: '押すと 白 → 黒 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.0,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = countSolutions(puzzle, limit);
        return { count, solution: solution ? { marks: solution.slice() } : null };
    },

    initialState: (puzzle) => ({ marks: new Array(puzzle.grid.length).fill(UNK) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'mark') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.grid.length) return state;
        if (value !== UNK && value !== WHITE && value !== BLACK) return state;
        // ヒントのマスは動かせない
        if (puzzle.grid[cell] > 0) return state;
        if (state.marks[cell] === value) return state;
        const marks = state.marks.slice();
        marks[cell] = value;
        return { marks };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { solved, errors } = judge(puzzle, state);
        return { solved, errors };
    },

    // 次の一手：答えとちがう色があれば外す。なければ、理屈で決まるマスを理由つきで示す（先読みでも決まらなければ、答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || yinYang.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const wrong = state.marks.findIndex((m, i) => puzzle.grid[i] === 0 && m !== UNK && m !== answer[i]);
        if (wrong >= 0) {
            return {
                input: { type: 'mark', cell: wrong, value: UNK },
                cells: [wrong],
                message: `この${colorName(state.marks[wrong])}はちがいます（ここは${colorName(answer[wrong])}です）。外しましょう`
            };
        }
        const st = colorsOf(puzzle, state.marks);
        const pick = directDeductions(puzzle, st)[0];
        if (pick) return { input: { type: 'mark', cell: pick.cell, value: pick.value }, cells: [pick.cell, ...pick.from], message: deductionMessage(pick) };
        const look = lookaheadDeduction(puzzle, st);
        if (look) return { input: { type: 'mark', cell: look.cell, value: look.value }, cells: [look.cell], message: lookaheadMessage(look) };
        const cell = st.findIndex(v => v === UNK);
        return { answerOnly: true, input: { type: 'mark', cell, value: answer[cell] }, cells: [cell], message: `${cellName(puzzle, cell)}は${colorName(answer[cell])}です` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'mark', cell: randomInt(random, puzzle.grid.length), value: randomInt(random, 3) };
    },

    render
};

export default yinYang;
