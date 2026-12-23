/**
 * へやわけ（Heyawake）
 * 盤が長方形の「部屋」に分かれ、一部の部屋に数字がある。マスを黒く塗り、
 * (1) 数字の部屋は、その数だけ黒 (2) 黒は隣りあわない (3) 白は全部つながる (4) 白い直線が3つ以上の部屋をつらぬかない、の4つを満たす
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 6×6、ふつうは 8×8、むずかしいは 10×10
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionBlack, judge, statusOf, directDeductions, lookaheadDeduction, roomsOf, lineName,
    SPECS, BLACK, MARK
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    if (!Number.isInteger(size) || size < 2 || size > 14 || !Array.isArray(puzzle.rooms) || !puzzle.rooms.length) return false;
    // 部屋は、盤を重なりなく、すきまなく分けている
    const seen = new Array(size * size).fill(false);
    for (const room of puzzle.rooms) {
        if (!room || ![room.r, room.c, room.h, room.w].every(Number.isInteger) || room.h < 1 || room.w < 1) return false;
        if (room.r < 0 || room.c < 0 || room.r + room.h > size || room.c + room.w > size) return false;
        if (room.n !== null && !(Number.isInteger(room.n) && room.n >= 0 && room.n <= room.h * room.w)) return false;
        for (let r = room.r; r < room.r + room.h; r++) {
            for (let c = room.c; c < room.c + room.w; c++) {
                if (seen[r * size + c]) return false;
                seen[r * size + c] = true;
            }
        }
    }
    return seen.every(Boolean);
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.size * puzzle.size
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
// 光らせるもの：決めるマス（番号）と、根拠のマス { why }（破線で区別する）
const hintCells = (cell, basis) => [cell, ...[...new Set(basis)].filter(c => c !== cell).map(why => ({ why }))];
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, item) {
    switch (item.rule) {
        case 'adjacent':
            return '黒のマスのとなりは、かならず白です（黒は隣りあえません）。このマスは白で確定です';
        case 'full': {
            const n = puzzle.rooms[item.room].n;
            return n === 0
                ? '数字が 0 の部屋には、黒を1つも塗れません。部屋の全部が白です'
                : `この部屋の数字は ${n} で、黒がもう ${n} 個そろっています。ほかのマスは白です`;
        }
        case 'need': {
            const n = puzzle.rooms[item.room].n;
            const open = n - item.from.length;
            return `この部屋は、黒があと ${open} 個必要です。白と決まっていないマスが、ちょうど ${open} 個しかないので、ぜんぶ黒です`;
        }
        case 'line':
            return `${lineName(item.window.line)}で、このマスが白だと、白い直線が3つの部屋をつらぬいてしまいます（白い直線は2部屋まで）。ほかのマスはもう白と決まっているので、ここは黒です`;
        case 'cut':
            return 'ここを黒にすると、白のマスがつながらなくなります。だから白です';
        default:
            return '';
    }
}
const lookaheadMessage = (item) => {
    const why = {
        adjacent: '黒が隣りあって',
        room: '部屋の黒の数が数字と合わなくなって',
        line: '白い直線が3つの部屋をつらぬいて',
        split: '白がつながらなくなって'
    }[item.kind] ?? '矛盾して';
    return item.value === 1
        ? `ここを白だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは黒です`
        : `ここを黒だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは白です`;
};

const heyawake = {
    id: 'heyawake',
    name: 'へやわけ',
    rules: [
        '盤は太い線で、いくつかの「部屋」に分かれています。部屋の中の数字は、その部屋で黒く塗るマスの数です。数字のない部屋は、何個塗ってもかまいません。次の4つを守って、マスを黒く塗ります。',
        '(1) 数字のある部屋は、その数だけ黒く塗ります。',
        '(2) 黒いマスは、縦にも横にも隣りあってはいけません（斜めはよいです）。',
        '(3) 白いマスは、全部が縦横につながっていなければいけません（黒に囲まれて、ひとりぼっちの白があってはいけません）。',
        '(4) 白いマスが縦か横に切れ目なく続いて、3つ以上の部屋をつらぬいてはいけません（2つの部屋までなら大丈夫です。途中に黒いマスがあれば、そこで切れます）。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「黒」→「印（白で確定の目印）」→「空き」の順に切り替わります。印は、白だと決めたマスを覚えておくためのものです。',
    controlsShort: '押すと 黒 → 印 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2.4,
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
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || heyawake.check(puzzle, state).solved) return null;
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
            return { input: { type: 'mark', cell: pick.cell, value: pick.value === 1 ? BLACK : MARK }, cells: hintCells(pick.cell, [...pick.from, ...(pick.room === undefined ? [] : roomsOf(puzzle)[pick.room].cells)]), message: deductionMessage(puzzle, pick) };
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
        return { type: 'mark', cell: randomInt(random, puzzle.size * puzzle.size), value: randomInt(random, 3) };
    },

    render
};

export default heyawake;
