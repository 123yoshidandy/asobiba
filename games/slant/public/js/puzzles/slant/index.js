/**
 * スラント（Slant。ごきげんななめ）
 * マスに斜線（／か＼）を1本ずつ引く。点の数字は、その点に触れる斜線の数。斜線はつながって輪を作らない
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5（理屈だけで解ける）、ふつうは 7×7（先読みが少し要る）、むずかしいは 9×9
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionOf, judge, nextDeduction, lookaheadDeduction, vertexRC, SPECS, SLASH, BACKSLASH, lineLabel
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 2 && size <= 12
        && typeof puzzle.clues === 'string' && puzzle.clues.length === (size + 1) ** 2 && /^[0-4.]+$/.test(puzzle.clues);
};
const validState = (puzzle, state) => Array.isArray(state?.cells) && state.cells.length === puzzle.size * puzzle.size
    && state.cells.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;
const vertexName = (puzzle, v) => { const { r, c } = vertexRC(puzzle.size, v); return `上から${r + 1}段目・左から${c + 1}列目の点`; };

// ヒントの理由
function deductionMessage(puzzle, item) {
    const mark = lineLabel(item.value);
    switch (item.rule) {
        case 'full':
            return item.k === 0
                ? `${vertexName(puzzle, item.vertex)}の数字は 0 です。0 の点には、斜線が1本も触れません。このマスは、その点を避けた向きの ${mark} です`
                : `${vertexName(puzzle, item.vertex)}の数字は ${item.k} で、触れる斜線がもう ${item.k} 本そろっています。残りのマスは、その点を避ける向き。このマスは ${mark} です`;
        case 'rest': {
            const need = item.k - item.touch;
            return item.k === 4
                ? `${vertexName(puzzle, item.vertex)}の数字は 4 です。4 つのマスの斜線が、全部この点に触れます。このマスは ${mark} です`
                : `${vertexName(puzzle, item.vertex)}の数字は ${item.k} で、あと ${need} 本が触れます。触れられる空きのマスがちょうど ${item.empty} 個なので、全部この点に触れる向き。このマスは ${mark} です`;
        }
        case 'loop':
            return `反対向きの斜線を引くと、斜線がつながって輪になってしまいます。輪は作れないので、このマスは ${mark} です`;
        default:
            return '';
    }
}
const lookaheadMessage = (item) => `ここを ${lineLabel(other3(item.value))} だとすると、ほかのマスが次々に決まっていき、数字が合わなくなるか輪ができてしまいます。だからここは ${lineLabel(item.value)} です`;
const other3 = (v) => 3 - v;

const slant = {
    id: 'slant',
    name: 'スラント',
    rules: [
        '格子のマスに、斜線を1本ずつ引きます。斜線は「／」か「＼」のどちらかで、すべてのマスに引きます。',
        '格子の点に書かれた数字は、その点に触れる斜線の数です（0〜4。角の点は最大1、へりの点は最大2になります）。',
        '斜線は、つながってぐるっと一周する輪（閉じた形）を作ってはいけません。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「／」→「＼」→「空き」の順に切り替わります。',
    controlsShort: '押すと ／ → ＼ → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2.4,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, cells } = countSolutions(puzzle, limit);
        return { count, solution: cells ? { cells } : null };
    },

    initialState: (puzzle) => ({ cells: new Array(puzzle.size * puzzle.size).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'set') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= state.cells.length) return state;
        if (value !== 0 && value !== 1 && value !== 2) return state;
        if (state.cells[cell] === value) return state;
        const cells = state.cells.slice();
        cells[cell] = value;
        return { cells };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        return judge(puzzle, state);
    },

    // 次の一手：答えとちがう斜線があれば消す。なければ、理屈で決まるマスを理由つきで示す（先読みでも決まらなければ、答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || slant.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const wrong = state.cells.findIndex((m, i) => m !== 0 && m !== answer[i]);
        if (wrong >= 0) {
            return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: 'この斜線はちがいます。消しましょう' };
        }
        const direct = nextDeduction(puzzle, state.cells);
        if (direct) {
            return { input: { type: 'set', cell: direct.cell, value: direct.value }, cells: [direct.cell, ...(direct.near ?? [])], message: deductionMessage(puzzle, direct) };
        }
        const look = lookaheadDeduction(puzzle, state.cells);
        if (look) {
            return { input: { type: 'set', cell: look.cell, value: look.value }, cells: [look.cell], message: lookaheadMessage(look) };
        }
        const cell = answer.findIndex((v, i) => state.cells[i] === 0 && v);
        return { answerOnly: true, input: { type: 'set', cell, value: answer[cell] }, cells: [cell], message: `${cellName(puzzle, cell)}は ${lineLabel(answer[cell])} です` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'set', cell: randomInt(random, state.cells.length), value: randomInt(random, 3) };
    },

    render
};

export { SLASH, BACKSLASH };
export default slant;
