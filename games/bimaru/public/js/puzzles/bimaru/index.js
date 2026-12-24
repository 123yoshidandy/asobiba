/**
 * ビマル（Bimaru・戦艦パズル）
 * N×N の海に、船が隠れている。各行・各列の右と下の数字は、その行・列にある船のマスの数。船は縦か横にまっすぐで、
 * 船どうしは、斜めでも接しない。いくつかのマスは、最初から水・船の一部（丸・半円・四角）が開いている
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 6×6、ふつうは 8×8、むずかしいは 10×10。ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionShips, judge, statusOf, directDeductions, lookaheadDeduction, validPuzzle,
    SPECS, WATER, SHIP, G_SINGLE, G_TOP, G_BOTTOM, G_LEFT, G_RIGHT, SHIP_NAMES
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.givens.length
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const lineName = (item) => (item.line === 'row' ? `${item.index + 1}行目` : `${item.index + 1}列目`);
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;
const shipName = (n) => (SHIP_NAMES[n] ? `${SHIP_NAMES[n]}（${n}マス）` : `${n}マスの船`);
const PIECE_NAMES = { [G_SINGLE]: '丸', [G_TOP]: '上の端', [G_BOTTOM]: '下の端', [G_LEFT]: '左の端', [G_RIGHT]: '右の端' };
const PIECE_NEXT = { [G_TOP]: '下', [G_BOTTOM]: '上', [G_LEFT]: '右', [G_RIGHT]: '左' };

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, item) {
    switch (item.rule) {
        case 'diag':
            return '船のななめとなりは、かならず水です（船どうしは、斜めでも接しません）';
        case 'ortho':
            return item.dir === 'h'
                ? '船が横に並んでいるので、この船は横向きです。上と下は、かならず水です'
                : '船が縦に並んでいるので、この船は縦向きです。左と右は、かならず水です';
        case 'line-full':
            return `${lineName(item)}の船は ${item.n} マスで、もう全部見つかっています。残りのマスは水です`;
        case 'line-rest':
            return `${lineName(item)}の船は ${item.n} マス。船にできるマスが、もうここしか残っていません。だからここは船です`;
        case 'piece':
            if (item.piece === G_SINGLE) return '丸は、1マスだけの船（潜水艦）です。まわりは全部水です';
            if (PIECE_NAMES[item.piece]) {
                return item.value === 1
                    ? `この半円は船の${PIECE_NAMES[item.piece]}で、船は${PIECE_NEXT[item.piece]}へ続きます。だからここは船です`
                    : `この半円は船の${PIECE_NAMES[item.piece]}なので、船が続く${PIECE_NEXT[item.piece]}以外のとなりは水です`;
            }
            return item.value === 1
                ? 'この四角は、船の途中です。となりの一方向がふさがっているので、もう一方向に船が続きます。ここは船です'
                : 'この四角は、船の途中です。船が向きの反対側には続かないので、ここは水です';
        case 'maxlen':
            return `船が ${item.n} マスつながりました。いま残っている一番長い船が ${item.n} マスなので、これ以上は伸びません。両はしは水です`;
        case 'toolong':
            return `ここを船にすると、${item.from.length + 1} マスの船になります。でも、そんなに長い船は、もう残っていません。だからここは水です`;
        case 'must-grow':
            return item.n === 1
                ? '1マスだけの船（潜水艦）は、もう全部見つかっています。この船は伸びるはずで、伸ばせるのはここだけです。ここは船です'
                : `${shipName(item.n)}は、もう全部見つかっています。この船はもっと長いはずで、伸ばせるのはここだけです。ここは船です`;
        default:
            return '';
    }
}
const lookaheadMessage = (item) => {
    const why = {
        adjacent: '船が斜めに接して', line: '行や列の船の数が合わなくなって', toolong: '長すぎる船ができて',
        fleet: '同じ長さの船が多すぎて', piece: 'ヒントの形と合わなくなって'
    }[item.kind] ?? '矛盾して';
    return item.value === 1
        ? `ここを水だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは船です`
        : `ここを船だとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは水です`;
};

const bimaru = {
    id: 'bimaru',
    name: 'ビマル',
    rules: [
        '海に隠れた船の場所を、すべて当てるパズルです。船は、戦艦（4マス）・巡洋艦（3マス）・駆逐艦（2マス）・潜水艦（1マス）です。隠れている数（艦隊）は、やさしい（6×6）が巡洋艦1・駆逐艦2・潜水艦3、ふつう（8×8）が戦艦1・巡洋艦1・駆逐艦2・潜水艦3、むずかしい（10×10）が戦艦1・巡洋艦2・駆逐艦3・潜水艦4です。遊ぶ画面では、盤の下に、長さごとの残りの数が出ます。盤の右と下の数字は、その行・列にある船のマスの数です。',
        '船は、縦か横にまっすぐに置きます。船どうしは、斜めでも接してはいけません（船のまわりの8マスには、ほかの船がありません）。',
        '最初から開いているマスがあります。波は水、丸は1マスだけの船（潜水艦）、半円は船の端（まるいほうが端で、反対側へ続く）、四角は船の途中です。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「水」→「船」→「空き」の順に切り替わります。船の形（端・中・単独）は、まわりの船から自動で描かれます。最初から開いているマスは動かせません。',
    controlsShort: '押すと 水 → 船 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2.4,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, ships } = countSolutions(puzzle, limit);
        return { count, solution: ships ? { marks: ships.map((s, i) => (s && puzzle.givens[i] === 0 ? SHIP : 0)) } : null };
    },

    initialState: (puzzle) => ({ marks: new Array(puzzle.givens.length).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'mark') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.givens.length) return state;
        if (value !== 0 && value !== 1 && value !== 2) return state;
        // ヒントのマスは動かせない
        if (puzzle.givens[cell] > 0) return state;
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
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || bimaru.check(puzzle, state).solved) return null;
        const answer = solutionShips(puzzle);
        if (!answer) return null;
        const wrong = state.marks.findIndex((m, i) => (m === SHIP && !answer[i]) || (m === WATER && answer[i]));
        if (wrong >= 0) {
            const message = state.marks[wrong] === SHIP ? 'この船の印はちがいます。外しましょう' : 'この水の印はちがいます。ここには船があります。印を外しましょう';
            return { input: { type: 'mark', cell: wrong, value: 0 }, cells: [wrong], message };
        }
        const st = statusOf(puzzle, state.marks);
        const direct = directDeductions(puzzle, st);
        // 船のほうが進みが大きいので先に（なければ、水）
        const pick = direct.find(d => d.value === 1) ?? direct[0];
        if (pick) {
            return { input: { type: 'mark', cell: pick.cell, value: pick.value === 1 ? SHIP : WATER }, cells: [pick.cell, ...pick.from], message: deductionMessage(puzzle, pick) };
        }
        const look = lookaheadDeduction(puzzle, st);
        if (look) {
            return { input: { type: 'mark', cell: look.cell, value: look.value === 1 ? SHIP : WATER }, cells: [look.cell], message: lookaheadMessage(look) };
        }
        const cell = answer.findIndex((s, i) => s && puzzle.givens[i] === 0 && state.marks[i] !== SHIP);
        if (cell < 0) return null;
        return { answerOnly: true, input: { type: 'mark', cell, value: SHIP }, cells: [cell], message: `${cellName(puzzle, cell)}は船です` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'mark', cell: randomInt(random, puzzle.givens.length), value: randomInt(random, 3) };
    },

    render
};

export default bimaru;
