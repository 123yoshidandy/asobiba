/**
 * クロドコ（Kurodoko）
 * 数字のマスは白。ほかのマスを黒く塗り、(1) 数字は、そのマスから縦横に見える白マスの数（自分を含む。黒か盤のはしで止まる）
 * (2) 黒が隣りあわない (3) 白が全部つながる、の3つを満たす
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5、ふつうは 7×7、むずかしいは 9×9
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionBlack, judge, statusOf, directDeductions, lookaheadDeduction, dirName,
    SPECS, BLACK, MARK
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 2 && size <= 12
        && Array.isArray(puzzle.grid) && puzzle.grid.length === size * size
        && puzzle.grid.every(g => Number.isInteger(g) && g >= 0 && g <= 2 * size - 1);
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.grid.length
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, item) {
    switch (item.rule) {
        case 'adjacent':
            return '黒のマスのとなりは、かならず白です（黒は隣りあえません）。このマスは白で確定です';
        case 'clue-white':
            return `${cellName(puzzle, item.clue)}の ${item.n} は、自分を入れて ${item.n} マス見えます。${dirName(item.dir)}以外では、多くても自分を入れて ${item.othersMax + 1} マスしか見えません。だから ${dirName(item.dir)}には少なくとも ${item.need} マス見えるはずで、ここは白です`;
        case 'clue-black':
            return `${cellName(puzzle, item.clue)}の ${item.n} は、${dirName(item.dir)}には多くても ${item.limit} マスしか見えません。ここ以外はもう白なので、ここを黒にして、見えるのを止めます`;
        case 'orphan':
            return 'ここを白にしても、ほかの白とつながれません（まわりが黒に囲まれています）。白は全部つながるので、ここは黒です';
        case 'cut':
            return 'ここを黒にすると、白のマスがつながらなくなります。だから白です';
        default:
            return '';
    }
}
const lookaheadMessage = (item) => {
    const why = { adjacent: '黒が隣りあって', clue: '数字の見える数が合わなくなって', split: '白がつながらなくなって' }[item.kind] ?? '矛盾して';
    return item.value === BLACK
        ? `ここを白だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは黒です`
        : `ここを黒だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは白です`;
};

const kurodoko = {
    id: 'kurodoko',
    name: 'クロドコ',
    rules: [
        '盤の数字のマスは、白です。そのほかのマスを、黒く塗りつぶします。次の3つを守ります。',
        '(1) 数字は、そのマスから上下左右にまっすぐ見える白いマスの数です（自分も数えます）。見えるのは、黒いマスか盤のはしの手前までで、そこで止まります。',
        '(2) 黒いマスは、縦にも横にも隣りあってはいけません（斜めはよいです）。',
        '(3) 白いマスは、全部が縦横につながっていなければいけません（黒に囲まれて、ひとりぼっちの白があってはいけません）。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「黒」→「印（白で確定の目印）」→「空き」の順に切り替わります。数字のマスは白で、動かせません。',
    controlsShort: '押すと 黒 → 印 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2.2,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, black } = countSolutions(puzzle, limit);
        return { count, solution: black ? { marks: black.map(b => (b ? BLACK : 0)) } : null };
    },

    initialState: (puzzle) => ({ marks: new Array(puzzle.grid.length).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'mark') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.grid.length) return state;
        if (value !== 0 && value !== 1 && value !== 2) return state;
        // 数字のマスは白で、動かせない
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

    // 次の一手：答えとちがう印があれば外す。なければ、理屈で決まるマスを理由つきで示す（先読みでも決まらなければ、答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || kurodoko.check(puzzle, state).solved) return null;
        const answer = solutionBlack(puzzle);
        if (!answer) return null;
        const wrong = state.marks.findIndex((m, i) => (m === BLACK && !answer[i]) || (m === MARK && answer[i]));
        if (wrong >= 0) {
            const message = state.marks[wrong] === BLACK ? 'この黒はちがいます。外しましょう' : 'この印（白で確定）はちがいます。ここは黒です。印を外しましょう';
            return { input: { type: 'mark', cell: wrong, value: 0 }, cells: [wrong], message };
        }
        const st = statusOf(puzzle, state.marks);
        const direct = directDeductions(puzzle, st);
        // 黒のほうが進みが大きいので先に（なければ、白の印）
        const pick = direct.find(d => d.value === 1) ?? direct[0];
        if (pick) {
            return { input: { type: 'mark', cell: pick.cell, value: pick.value === 1 ? BLACK : MARK }, cells: [pick.cell, ...pick.from], message: deductionMessage(puzzle, pick) };
        }
        const look = lookaheadDeduction(puzzle, st);
        if (look) {
            return { input: { type: 'mark', cell: look.cell, value: look.value === 1 ? BLACK : MARK }, cells: [look.cell], message: lookaheadMessage(look) };
        }
        const cell = answer.findIndex((b, i) => b && state.marks[i] !== BLACK);
        return { answerOnly: true, input: { type: 'mark', cell, value: BLACK }, cells: [cell], message: `${cellName(puzzle, cell)}は黒です` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'mark', cell: randomInt(random, puzzle.grid.length), value: randomInt(random, 3) };
    },

    render
};

export default kurodoko;
