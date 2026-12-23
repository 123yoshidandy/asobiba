/**
 * クリーク（Creek）
 * マスの頂点（4つのマスが集まる交点）に、0〜4 の数字が書いてある。数字は、その頂点に集まる4つのマスのうち、黒く塗るマスの数
 * 黒でないマス（白）は、全部が縦横につながって1つの領域になる（黒はつながっていなくてよい）
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5、ふつうは 7×7、むずかしいは 9×9
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionBlack, judge, statusOf, directDeductions, lookaheadDeduction,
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
        && Array.isArray(puzzle.clues) && puzzle.clues.length === (size - 1) * (size - 1)
        && puzzle.clues.every(c => Number.isInteger(c) && c >= -1 && c <= 4);
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.size * puzzle.size
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, item) {
    switch (item.rule) {
        case 'clue-full':
            return item.n === 0
                ? 'この 0 のまわりには、黒のマスは1つもありません。ここは白です'
                : `この ${item.n} のまわりには、もう黒のマスが ${item.n} つあります。数字の数だけ黒があるので、残りのここは白です`;
        case 'clue-need':
            return item.n === 4
                ? 'この 4 のまわりの4マスは、全部黒です'
                : `この ${item.n} のまわりは、白と決まったマスを除くと、残りが ${item.others} マスだけです。黒が ${item.n} つ要るので、ここも黒です`;
        case 'orphan':
            return 'ここを白にしても、ほかの白とつながれません（まわりが黒に囲まれています）。白は全部つながるので、ここは黒です';
        case 'cut':
            return 'ここを黒にすると、白のマスが2つに分かれてしまいます。白は全部つながるので、ここは白です';
        default:
            return '';
    }
}
const lookaheadMessage = (item) => {
    const why = item.kind === 'clue' ? '数字の黒の数が合わなくなって' : '白がつながらなくなって';
    return item.value === 1
        ? `ここを白だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは黒です`
        : `ここを黒だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは白です`;
};

const creek = {
    id: 'creek',
    name: 'クリーク',
    rules: [
        '盤のマスの角（4つのマスが集まる点）に、0〜4 の数字が書いてあります。マスを黒く塗りつぶします。',
        '(1) 角の数字は、その角に集まる4つのマスのうち、黒に塗るマスの数です。数字のない角は、いくつでもかまいません。',
        '(2) 黒でないマス（白）は、全部が縦横につながって、1つの領域になっていなければいけません（黒はつながっていなくてもよいです）。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「黒」→「印（白で確定の目印）」→「空き」の順に切り替わります。',
    controlsShort: '押すと 黒 → 印 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 1.5,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, black } = countSolutions(puzzle, limit);
        return { count, solution: black ? { marks: black.map(b => (b ? BLACK : 0)) } : null };
    },

    initialState: (puzzle) => ({ marks: new Array(puzzle.size * puzzle.size).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'mark' || !validPuzzle(puzzle) || !validState(puzzle, state)) return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= state.marks.length) return state;
        if (value !== 0 && value !== 1 && value !== 2) return state;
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
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || creek.check(puzzle, state).solved) return null;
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
        if (cell < 0) return null;
        return { answerOnly: true, input: { type: 'mark', cell, value: BLACK }, cells: [cell], message: `${cellName(puzzle, cell)}は黒です` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'mark', cell: randomInt(random, puzzle.size * puzzle.size), value: randomInt(random, 3) };
    },

    render
};

export default creek;
