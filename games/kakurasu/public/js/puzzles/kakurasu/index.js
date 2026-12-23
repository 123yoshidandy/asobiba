/**
 * カクラス（Kakurasu）
 * N×N の盤のマスを塗る。各行の、塗ったマスの列の位置（左から 1、2、…）の合計が右の数字になり、
 * 各列の、塗ったマスの行の位置（上から 1、2、…）の合計が下の数字になるようにする
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 4×4、ふつうは 6×6、むずかしいは 8×8
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionFill, judge, statusOf, directDeductions, sortDeductions, lookaheadDeduction,
    lineName, lineCells, SPECS, FILL, MARK
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    const max = Number.isInteger(size) ? (size * (size + 1)) / 2 : 0;
    const okList = (list) => Array.isArray(list) && list.length === size && list.every(v => Number.isInteger(v) && v >= 0 && v <= max);
    return Number.isInteger(size) && size >= 2 && size <= 10 && okList(puzzle.rows) && okList(puzzle.cols);
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.size * puzzle.size
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, item) {
    const name = lineName(puzzle.size, item.line);
    const target = item.line < puzzle.size ? puzzle.rows[item.line] : puzzle.cols[item.line - puzzle.size];
    const pos = item.line < puzzle.size ? '列' : '行';
    switch (item.rule) {
        case 'zero':
            return `${name}の ${target} は、いま塗ってあるマスだけでちょうどです。これ以上は足せないので、ここは塗りません`;
        case 'all':
            return `${name}の ${target} は、いま塗ってあるマスと、残りのマスを全部塗った合計とちょうど同じです。だからここも塗ります`;
        case 'big':
            return `${name}は、あと ${item.remaining} 足りません。このマスの${pos}の位置は ${item.weight} で、足りない数より大きいので、塗ると超えてしまいます。ここは塗りません`;
        case 'in':
            return `${name}の、あと ${item.remaining} を作る組み合わせは、どれも、このマス（${pos}の位置 ${item.weight}）を使います。だからここは塗ります`;
        case 'out':
            return `${name}の、あと ${item.remaining} を作る組み合わせは、どれも、このマス（${pos}の位置 ${item.weight}）を使いません。だからここは塗りません`;
        default:
            return '';
    }
}
const lookaheadMessage = (item) => (item.value === 1
    ? 'ここを塗らないとすると、ほかのマスが次々に決まっていき、どこかの行か列の数字が作れなくなります。だからここは塗ります'
    : 'ここを塗るとすると、ほかのマスが次々に決まっていき、どこかの行か列の数字が作れなくなります。だからここは塗りません');

const kakurasu = {
    id: 'kakurasu',
    name: 'カクラス',
    rules: [
        '盤のマスを塗って、まわりの数字に合わせます。上と左に小さく書いてある 1・2・3… が、マスの位置（番号）です。',
        '右の数字は、その行で塗ったマスの「列の位置（左から 1、2、…）」の合計です。たとえば 1列目と3列目を塗ると 1+3 で 4 です。',
        '下の数字は、その列で塗ったマスの「行の位置（上から 1、2、…）」の合計です。',
        'どの行も、どの列も、数字にちょうど合えば完成です。答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「塗る」→「印（ここは塗らない、の目印）」→「空き」の順に切り替わります。印は判定に使いません。',
    controlsShort: '押すと 塗る → 印 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.0,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, fill } = countSolutions(puzzle, limit);
        return { count, solution: fill ? { marks: fill.map(f => (f ? FILL : 0)) } : null };
    },

    initialState: (puzzle) => ({ marks: new Array(puzzle.size * puzzle.size).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'mark') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.size * puzzle.size) return state;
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
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || kakurasu.check(puzzle, state).solved) return null;
        const answer = solutionFill(puzzle);
        if (!answer) return null;
        const wrong = state.marks.findIndex((m, i) => (m === FILL && !answer[i]) || (m === MARK && answer[i]));
        if (wrong >= 0) {
            const message = state.marks[wrong] === FILL ? 'この塗りはちがいます。外しましょう' : 'この印（塗らない）はちがいます。ここは塗るマスです。印を外しましょう';
            return { input: { type: 'mark', cell: wrong, value: 0 }, cells: [wrong], message };
        }
        const st = statusOf(puzzle, state.marks);
        const direct = directDeductions(puzzle, st);
        const fresh = Array.isArray(direct) ? sortDeductions(direct.filter(d => st[d.cell] === 0)) : [];
        // 塗る手のほうが進みが大きいので先に（なければ、塗らない印）
        const pick = fresh.find(d => d.value === 1 && d.rule !== 'in') ?? fresh[0];
        if (pick) {
            const others = lineCells(puzzle.size, pick.line).filter(c => c !== pick.cell && state.marks[c] === FILL);
            return { input: { type: 'mark', cell: pick.cell, value: pick.value === 1 ? FILL : MARK }, cells: [pick.cell, ...others], message: deductionMessage(puzzle, pick) };
        }
        const look = lookaheadDeduction(puzzle, st);
        if (look) {
            return { input: { type: 'mark', cell: look.cell, value: look.value === 1 ? FILL : MARK }, cells: [look.cell], message: lookaheadMessage(look) };
        }
        const cell = answer.findIndex((b, i) => (b ? state.marks[i] !== FILL : state.marks[i] === 0));
        return { answerOnly: true, input: { type: 'mark', cell, value: answer[cell] ? FILL : MARK }, cells: [cell], message: `${cellName(puzzle, cell)}は${answer[cell] ? '塗る' : '塗らない'}マスです` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'mark', cell: randomInt(random, puzzle.size * puzzle.size), value: randomInt(random, 3) };
    },

    render
};

export default kakurasu;
