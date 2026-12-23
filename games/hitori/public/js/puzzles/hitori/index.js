/**
 * ひとりにしてくれ（Hitori）
 * 数字の書いてあるマスを黒く塗り、(1) 黒くないマスの数字が同じ行・列で重ならない (2) 黒が隣りあわない (3) 白が全部つながる、の3つを満たす
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ（余分な黒を足す解もない）
 * やさしいは 5×5、ふつうは 7×7、むずかしいは 9×9
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionBlack, judge, statusOf, directDeductions, lookaheadDeduction, lineName,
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
        && puzzle.grid.every(g => Number.isInteger(g) && g >= 1 && g <= size);
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.grid.length
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
// 光らせるもの：決めるマス（番号）と、根拠のマス { why }（破線で区別する）
const hintCells = (cell, basis) => [cell, ...[...new Set(basis)].filter(c => c !== cell).map(why => ({ why }))];
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, item) {
    const d = puzzle.grid[item.cell];
    switch (item.rule) {
        case 'adjacent':
            return `黒のマスのとなりは、かならず白です（黒は隣りあえません）。このマスは白で確定です`;
        case 'dup':
            return `同じ${lineName(item.line ?? lineOf(puzzle, item))}に、白で決まった ${d} があります。同じ数字は白で重なれないので、この ${d} は黒です`;
        case 'sandwich':
            return `${lineName(item.line)}で、${d} が1つおいて並んでいます。まん中を黒にすると、両はしの ${d} の片方が黒になって隣りあってしまうので、まん中は白です`;
        case 'pair':
            return `${lineName(item.line)}に ${d} が並んでいて、どちらかは黒です（両方白だと重なり、両方黒だと隣りあいます）。白に残る ${d} と重なるので、ほかの ${d} は黒です`;
        case 'cut':
            return 'ここを黒にすると、白のマスがつながらなくなります。だから白です';
        default:
            return '';
    }
}
// 'dup' の理由に出す行・列（白で決まったマスと同じ行か列）
function lineOf(puzzle, item) {
    const from = item.from[0];
    return { kind: Math.floor(from / puzzle.size) === Math.floor(item.cell / puzzle.size) ? 'row' : 'col', index: Math.floor(from / puzzle.size) === Math.floor(item.cell / puzzle.size) ? Math.floor(item.cell / puzzle.size) : item.cell % puzzle.size };
}
const lookaheadMessage = (item) => {
    const why = { adjacent: '黒が隣りあって', dup: '同じ数字の白が重なって', split: '白がつながらなくなって' }[item.kind] ?? '矛盾して';
    return item.value === BLACK
        ? `ここを白だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは黒です`
        : `ここを黒だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは白です`;
};

const hitori = {
    id: 'hitori',
    name: 'ひとりにしてくれ',
    rules: [
        '数字の書いてあるマスを、黒く塗りつぶします。次の3つを守ります。',
        '(1) 黒くないマス（白いマス）の数字は、同じ行・同じ列に2回以上出てはいけません（同じ数字が重なったら、どちらかを黒にします）。',
        '(2) 黒いマスは、縦にも横にも隣りあってはいけません（斜めはよいです）。',
        '(3) 白いマスは、全部が縦横につながっていなければいけません（黒に囲まれて、ひとりぼっちの白があってはいけません）。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「黒」→「印（白で確定の目印）」→「空き」の順に切り替わります。印は、白だと決めたマスを覚えておくためのものです。',
    controlsShort: '押すと 黒 → 印 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.3,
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
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || hitori.check(puzzle, state).solved) return null;
        const answer = solutionBlack(puzzle);
        if (!answer) return null;
        const wrong = state.marks.findIndex((m, i) => (m === BLACK && !answer[i]) || (m === MARK && answer[i]));
        if (wrong >= 0) {
            const message = state.marks[wrong] === BLACK ? 'この黒はちがいます。外しましょう' : 'この印（白で確定）はちがいます。ここは黒です。印を外しましょう';
            return { input: { type: 'mark', cell: wrong, value: 0 }, cells: [wrong], message };
        }
        const st = statusOf(state.marks);
        const direct = directDeductions(puzzle, st);
        // 黒のほうが進みが大きいので先に（なければ、白の印）
        const pick = direct.find(d => d.value === 1) ?? direct[0];
        if (pick) {
            return { input: { type: 'mark', cell: pick.cell, value: pick.value === 1 ? BLACK : MARK }, cells: hintCells(pick.cell, pick.from), message: deductionMessage(puzzle, pick) };
        }
        const look = lookaheadDeduction(puzzle, st);
        if (look) {
            return { input: { type: 'mark', cell: look.cell, value: look.value === 1 ? BLACK : MARK }, cells: hintCells(look.cell, look.cells ?? []), message: lookaheadMessage(look) };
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

export default hitori;
