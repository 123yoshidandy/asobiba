/**
 * タパ（Tapa）
 * 数字のマスは白。ほかのマスを黒く塗り、(1) 数字のマスのまわり8マスにある、連続した黒の長さが数字と合う（数字が2つ以上なら、順不同で、それぞれが別の連続）
 * (2) 黒が全部縦横につながる (3) 黒が2×2のかたまりを作らない、の3つを満たす
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5、ふつうは 7×7、むずかしいは 9×9
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionBlack, judge, statusOf, directDeductions, lookaheadDeduction, ringCounts,
    SPECS, BLACK, MARK
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validClue = (clue) => clue === 0 || (Array.isArray(clue) && clue.length >= 1 && clue.length <= 4
    && clue.every(g => Number.isInteger(g) && g >= 0 && g <= 8));
const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 2 && size <= 12
        && Array.isArray(puzzle.clues) && puzzle.clues.length === size * size && puzzle.clues.every(validClue);
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.clues.length
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;
const clueName = (puzzle, c) => `${cellName(puzzle, c)}の数字（${puzzle.clues[c].join(' ')}）`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, st, item) {
    switch (item.rule) {
        case 'clue': {
            const clue = puzzle.clues[item.clue];
            const total = clue.reduce((a, b) => a + b, 0);
            const { black, unknown } = ringCounts(puzzle, st, item.clue);
            const name = clueName(puzzle, item.clue);
            if (total === 0) return `${name}の 0 は、まわりの8マスに黒がないということです。ここは白です`;
            if (item.value === 2 && black === total) return `${name}の黒は、もう ${total} マスそろっています。まわりの残りのマスは白です`;
            if (item.value === 1 && black + unknown === total) return `${name}は、黒があと ${total - black} マス要るのに、まわりの空きがちょうど ${unknown} マスです。ここは黒です`;
            return item.value === 1
                ? `${name}のまわりは、ここを白にすると、数字どおりの黒の並びが作れません。だからここは黒です`
                : `${name}のまわりは、ここを黒にすると、数字どおりの黒の並びが作れません。だからここは白です`;
        }
        case 'block':
            return 'ここを黒にすると、黒が縦横2×2のかたまりになってしまいます。だからここは白です';
        case 'island':
            return 'ここを黒にしても、ほかの黒とつながれません（まわりが白に囲まれています）。黒は全部つながるので、ここは白です';
        case 'cut':
            return 'ここを白にすると、黒が2つ以上に分かれてしまいます。黒は全部つながるので、ここは黒です';
        default:
            return '';
    }
}
const lookaheadMessage = (item) => {
    const why = { block: '黒が2×2のかたまりになって', clue: '数字の黒の並びが合わなくなって', split: '黒がつながらなくなって' }[item.kind] ?? '矛盾して';
    return item.value === 2
        ? `ここを黒だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは白です`
        : `ここを白だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは黒です`;
};

const tapa = {
    id: 'tapa',
    name: 'タパ',
    rules: [
        '盤の数字のマスは、白です。そのほかのマスを、黒く塗りつぶします。次の3つを守ります。',
        '(1) 数字は、そのマスのまわりの8マスにある、黒のつながりの長さです。まわりをぐるりと1周して、黒が続いているまとまりの長さを数えます。数字が2つ以上あるときは、それぞれが別のまとまり（間に白が入る）で、並ぶ順番は自由です。0 は、まわりに黒がないという意味です。盤の外は白として数えます。',
        '(2) 黒いマスは、全部が縦横につながって、1つのかたまりにならなければいけません。',
        '(3) 黒いマスで、縦横2×2のかたまりを作ってはいけません。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「黒」→「印（白で確定の目印）」→「空き」の順に切り替わります。数字のマスは白で、動かせません。',
    controlsShort: '押すと 黒 → 印 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2.8,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, black } = countSolutions(puzzle, limit);
        return { count, solution: black ? { marks: black.map(b => (b ? BLACK : 0)) } : null };
    },

    initialState: (puzzle) => ({ marks: new Array(puzzle.clues.length).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'mark') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.clues.length) return state;
        if (value !== 0 && value !== 1 && value !== 2) return state;
        // 数字のマスは白で、動かせない
        if (Array.isArray(puzzle.clues[cell])) return state;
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
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || tapa.check(puzzle, state).solved) return null;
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
        const pick = direct.find(d => d.value === 1 && d.rule === 'clue') ?? direct.find(d => d.rule === 'clue') ?? direct.find(d => d.value === 1) ?? direct[0];
        if (pick) {
            const cells = pick.clue >= 0 ? [pick.cell, pick.clue] : [pick.cell];
            return { input: { type: 'mark', cell: pick.cell, value: pick.value === 1 ? BLACK : MARK }, cells, message: deductionMessage(puzzle, st, pick) };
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
        return { type: 'mark', cell: randomInt(random, puzzle.clues.length), value: randomInt(random, 3) };
    },

    render
};

export default tapa;
