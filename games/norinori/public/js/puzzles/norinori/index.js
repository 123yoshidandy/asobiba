/**
 * のりのり（Norinori）
 * 太い線で区切られた領域ごとに、マスをちょうど2つ黒く塗る。黒いマスは、どれも縦か横にちょうど1つの黒いマスと隣りあう（黒は2マス組のドミノになる）
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5、ふつうは 7×7、むずかしいは 8×8
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionBlack, judge, statusOf, directDeductions, lookaheadDeduction, directionName,
    SPECS, BLACK, MARK
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    if (!(Number.isInteger(size) && size >= 2 && size <= 12 && Array.isArray(puzzle.regions) && puzzle.regions.length === size * size)) return false;
    if (!puzzle.regions.every(r => Number.isInteger(r) && r >= 0 && r < size * size)) return false;
    // 領域の番号は 0 から途切れず並ぶ
    const max = Math.max(...puzzle.regions);
    return new Set(puzzle.regions).size === max + 1;
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.regions.length
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, item) {
    switch (item.rule) {
        case 'region-full':
            return 'この領域には、黒がもう2つあります。黒は領域ごとにちょうど2つなので、ほかのマスは白です';
        case 'region-need':
            return item.from.length
                ? 'この領域は、白と決まったマスを除くと、のこりがちょうど2マスです。黒は2つ要るので、のこりはどちらも黒です'
                : 'この領域は、白と決まったマスを除くと、のこりがちょうど2マスです。黒は2つ要るので、どちらも黒です';
        case 'partner-done':
            return '黒のマスには、となりに黒がもう1つあります。黒のとなりの黒はちょうど1つなので、ほかのとなりは白です';
        case 'partner-only': {
            const partner = item.from[0];
            return `${cellName(puzzle, partner)}の黒は、となりに黒が1つ要ります。となりになれるのは${directionName(puzzle.size, partner, item.cell)}のマスだけなので、ここは黒です`;
        }
        case 'crowd':
            return 'ここを黒にすると、となりに黒が2つ並んでしまいます（黒のとなりの黒は1つだけ）。だから白です';
        case 'isolated':
            return 'となりが全部白なので、ここを黒にしても、となりに黒がありません（黒は2つ組になります）。だから白です';
        default:
            return '';
    }
}
const lookaheadMessage = (item) => {
    const why = { region: '領域の黒が2つにならなくなって', adjacent: '黒が3つ以上つながって', lonely: '相手のいない黒ができて' }[item.kind] ?? '矛盾して';
    return item.value === BLACK
        ? `ここを白だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは黒です`
        : `ここを黒だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは白です`;
};

const norinori = {
    id: 'norinori',
    name: 'のりのり',
    rules: [
        '太い線で区切られた「領域」ごとに、マスをちょうど2つ、黒く塗ります。',
        '黒いマスは、どれも、縦か横にちょうど1つの黒いマスと隣りあわなければいけません（斜めは数えません）。つまり、黒は2マスつながったドミノの形になります。',
        'ドミノは、領域の境目をまたいでもかまいません。3つ以上の黒がつながったり、ひとりぼっちの黒があったりしてはいけません。',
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

    initialState: (puzzle) => ({ marks: new Array(puzzle.regions.length).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'mark') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.regions.length) return state;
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
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || norinori.check(puzzle, state).solved) return null;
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
            const region = pick.region >= 0 ? puzzle.regions.map((r, i) => (r === pick.region ? i : -1)).filter(i => i >= 0) : [];
            return {
                input: { type: 'mark', cell: pick.cell, value: pick.value === 1 ? BLACK : MARK },
                cells: [...new Set([pick.cell, ...pick.from, ...region])],
                message: deductionMessage(puzzle, pick)
            };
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
        return { type: 'mark', cell: randomInt(random, puzzle.regions.length), value: randomInt(random, 3) };
    },

    render
};

export default norinori;
