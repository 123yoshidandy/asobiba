/**
 * LITS（エルアイティーエス）
 * 盤は色のついた領域に分かれている。領域ごとに、ちょうど4マスつながった形（L・I・T・S のどれか）を1つ塗る
 * (1) 塗ったマスは全部つながる (2) 同じ形が辺で隣りあってはいけない (3) 2×2 を全部塗ってはいけない
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionShaded, judge, deduceShade, SPECS, SHADE, MARK
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 3 && size <= 12
        && Array.isArray(puzzle.regions) && puzzle.regions.length === size * size
        && puzzle.regions.every(r => Number.isInteger(r) && r >= 0 && r < size * size);
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.regions.length
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const describe = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}・領域 ${SPECS[difficulty].regions}つ`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントで光らせるもの（cells）：マスの番号のほかに、n + 領域の番号（太い枠）、n + 領域の数 + 領域の番号（うすい枠）
const focusOf = (puzzle, cell, neighbors = []) => {
    const n = puzzle.size * puzzle.size;
    const count = Math.max(...puzzle.regions) + 1;
    return [cell, n + puzzle.regions[cell], ...neighbors.map(r => n + count + r)];
};

// ヒントの理由（理屈で決まる「塗るマス」）
function deduceMessage(item) {
    switch (item.level) {
        case 0:
            return item.options === 1
                ? '太い枠の領域に入る4マスのつながりは、もう1通りしかありません。ここは塗るマスです'
                : '太い枠の領域に入る4マスのつながりは、どの置き方でも、ここを通ります。だから塗るマスです';
        case 1:
            return 'うすい枠の領域の形と見くらべると、同じ形が辺で隣りあったり、2×2 になったりする置き方が消えて、太い枠の領域の置き方がしぼられます。残った置き方は、どれもここを通ります';
        case 2:
            return '塗ったマスは全部つながります。ほかの領域とつながれない置き方が消えて、太い枠の領域の置き方がしぼられます。残った置き方は、どれもここを通ります';
        default:
            return '太い枠の領域の置き方のうち、ここを通らないものは、「そうだとすると、ほかの領域が次々に決まって矛盾する」ので使えません。残った置き方は、どれもここを通ります';
    }
}

const lits = {
    id: 'lits',
    name: 'LITS',
    rules: [
        '盤は、色と太い線で、いくつかの領域に分かれています。領域ごとに、ちょうど4マスがつながった形を1つだけ塗ります。形は L・I・T・S の4種類で、回転や裏返しは同じ形とみなします（L は J も、S は Z も含みます）。名前は、この4つの文字からきています。',
        '(1) 塗ったマスは、盤の全体で、縦横に1つながりにつながっていなければいけません。',
        '(2) 同じ形は、辺で隣りあってはいけません（別の領域どうしでも、同じ形が縦か横に接すると、だめです。斜めはよいです）。',
        '(3) 2×2 の4マスが全部塗られてはいけません。',
        '4マスの形がそろった領域には、その形の文字が出ます。答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すかなぞると、盤の下の「塗る」「印（塗らない目印）」で選んだほうが付きます。同じもののマスから始めると、消します。',
    controlsShort: '押すかなぞって、下で選んだほうを付ける',
    difficulties: { easy: describe('easy'), normal: describe('normal'), hard: describe('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 4,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, cells } = countSolutions(puzzle, limit);
        const marks = new Array(puzzle.size * puzzle.size).fill(0);
        cells?.forEach(c => { marks[c] = SHADE; });
        return { count, solution: cells ? { marks } : null };
    },

    initialState: (puzzle) => ({ marks: new Array(puzzle.size * puzzle.size).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'mark') return state;
        const { value } = input;
        const cells = input.cells ?? [input.cell];
        if (!Array.isArray(cells) || !cells.every(c => Number.isInteger(c) && c >= 0 && c < state.marks.length)) return state;
        if (value !== 0 && value !== 1 && value !== 2) return state;
        if (cells.every(c => state.marks[c] === value)) return state;
        const marks = state.marks.slice();
        cells.forEach(c => { marks[c] = value; });
        return { marks };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { solved, errors, reason } = judge(puzzle, state);
        return { solved, errors, reason };
    },

    // 次の一手：答えとちがう印があれば外す。なければ、理屈で決まる「塗るマス」を理由つきで示す（決まらなければ、答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || lits.check(puzzle, state).solved) return null;
        const answer = solutionShaded(puzzle);
        if (!answer) return null;
        const wrong = state.marks.findIndex((m, i) => (m === SHADE && !answer[i]) || (m === MARK && answer[i]));
        if (wrong >= 0) {
            const message = state.marks[wrong] === SHADE ? 'この塗りはちがいます。外しましょう' : 'この印（塗らない目印）はちがいます。ここは塗るマスです。印を外しましょう';
            return { input: { type: 'mark', cell: wrong, value: 0 }, cells: [wrong], message };
        }
        const item = deduceShade(puzzle, state.marks);
        if (item) return { input: { type: 'mark', cell: item.cell, value: SHADE }, cells: focusOf(puzzle, item.cell, item.neighbors), message: deduceMessage(item) };
        const cell = answer.findIndex((b, i) => b && state.marks[i] !== SHADE);
        return { answerOnly: true, input: { type: 'mark', cell, value: SHADE }, cells: [cell], message: `${cellName(puzzle, cell)}は、塗るマスです` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'mark', cell: randomInt(random, puzzle.size * puzzle.size), value: randomInt(random, 3) };
    },

    render
};

export default lits;
