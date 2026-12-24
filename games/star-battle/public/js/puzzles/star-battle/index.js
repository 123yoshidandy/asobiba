/**
 * スターバトル（Star Battle）
 * N×N の盤が N 個の領域に分かれている。どの行・列・領域にも、星をちょうど k 個（1 か 2）置く。星どうしは、斜めを含めて隣りあってはいけない
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5（k=1）、ふつうは 8×8（k=1）、むずかしいは 10×10（k=2）
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionStars, judge, statusOf, directDeductions, lookaheadDeduction, groupName, groupsOf,
    SPECS, STAR, DOT
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 4 && size <= 12 && (puzzle.k === 1 || puzzle.k === 2)
        && Array.isArray(puzzle.regions) && puzzle.regions.length === size * size
        && puzzle.regions.every(g => Number.isInteger(g) && g >= 0 && g < size);
};
const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.regions.length
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

const sizeLabel = (difficulty) => {
    const { size, k } = SPECS[difficulty];
    return `${size}×${size}（星${k}つ）`;
};
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// 説明の文で「この領域」「光っている領域」と呼ぶ領域のマス（全部を理由として光らせる）
function namedRegionCells(puzzle, item) {
    let indexes = [];
    if (item.rule === 'last') {
        if (item.group.type === 'region') indexes = [item.group.index];
    } else if (item.rule === 'confine') {
        if (item.from.type === 'region' && item.to.type !== 'region') indexes = item.from.indexes;
        else if (item.to.type === 'region' && item.from.type !== 'region') indexes = item.to.indexes;
    }
    return indexes.flatMap(g => groupsOf(puzzle).region[g].cells);
}

// ヒントの理由
function deductionMessage(puzzle, item) {
    const k = puzzle.k;
    if (item.rule === 'last') {
        const name = item.group.type === 'region' ? 'この領域' : groupName(puzzle, item.group.type, [item.group.index]);
        const more = item.need === k ? `星を${k}つ` : `あと星を${item.need}つ`;
        return `${name}には${more}置く必要があり、星を置ける（まだ星でないと決まっていない）マスが${item.need}つしか残っていません。そのマスは星です`;
    }
    if (item.rule === 'confine') {
        const from = groupName(puzzle, item.from.type, item.from.indexes);
        const to = groupName(puzzle, item.to.type, item.to.indexes);
        const count = item.from.indexes.length;
        if (item.from.type === item.to.type || (item.from.type !== 'region' && item.to.type !== 'region')) {
            return `${from}の星は、どれも${to}の中に入ります。${to}の星は${from}の分で足りるので、${to}のほかのマスに星は置けません`;
        }
        if (item.from.type === 'region') {
            return `光っている領域${count > 1 ? '（合わせて）' : ''}の星は、どれも${to}の中に入ります。${to}の星はその領域の分で足りるので、${to}のほかのマスに星は置けません`;
        }
        return `${from}の星は、どれも光っている領域${count > 1 ? '（合わせて）' : ''}の中に入ります。その領域の星は${from}の分で足りるので、領域のほかのマスに星は置けません`;
    }
    return '';
}
const lookaheadMessage = (item) => {
    const why = { clash: '星が隣りあって', short: '星を置けるマスが足りなくなって' }[item.kind] ?? '矛盾して';
    return item.value === STAR
        ? `ここに星がないとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここは星です`
        : `ここに星があるとすると、ほかのマスが次々に決まっていき、${why}行きづまります。だからここには星がありません`;
};

const starBattle = {
    id: 'star-battle',
    name: 'スターバトル',
    rules: [
        '盤は、太い線で、いくつかの領域に分かれています。星を、次の決まりで置きます。',
        '(1) どの行にも、どの列にも、どの領域にも、星をちょうど同じ数だけ置きます（やさしい・ふつうは1つ、むずかしいは2つ）。',
        '(2) 星どうしは、縦・横・斜めのどこでも隣りあってはいけません。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、「星」→「点（星がないと決めた印）」→「空き」の順に切り替わります。空きマスから指をなぞると、通った空きマスに点を続けて打てます。点は、星がないと決めたマスを覚えておくためのものです。',
    controlsShort: '押すと 星 → 点 → 空き の順に変わる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.3,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, stars } = countSolutions(puzzle, limit);
        return { count, solution: stars ? { marks: Array.from(stars, s => (s ? STAR : 0)) } : null };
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

    // cells の先頭は手を入れるマス、残りは理由のマス（画面で光り方を分ける）
    // 次の一手：答えとちがう印があれば外す。なければ、理屈で決まるマスを理由つきで示す（先読みでも決まらなければ、答えの星を1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || starBattle.check(puzzle, state).solved) return null;
        const answer = solutionStars(puzzle);
        if (!answer) return null;
        const wrong = state.marks.findIndex((m, i) => (m === STAR && !answer[i]) || (m === DOT && answer[i]));
        if (wrong >= 0) {
            const message = state.marks[wrong] === STAR ? 'この星はちがいます。外しましょう' : 'この点（星がないと決めた印）はちがいます。ここは星です。点を外しましょう';
            return { input: { type: 'mark', cell: wrong, value: 0 }, cells: [wrong], message };
        }
        const st = statusOf(puzzle, state.marks);
        const direct = directDeductions(puzzle, st);
        // 星のほうが進みが大きいので先に（なければ、点）
        const pick = direct.find(d => d.value === 1) ?? direct[0];
        if (pick) {
            const reason = pick.rule === 'last' ? pick.group.cells.filter(i => st[i] === 0) : (pick.source ?? []);
            return { input: { type: 'mark', cell: pick.cell, value: pick.value === 1 ? STAR : DOT }, cells: [...new Set([pick.cell, ...reason, ...namedRegionCells(puzzle, pick)])], message: deductionMessage(puzzle, pick) };
        }
        const look = lookaheadDeduction(puzzle, st);
        if (look) {
            return { input: { type: 'mark', cell: look.cell, value: look.value === 1 ? STAR : DOT }, cells: [look.cell], message: lookaheadMessage(look) };
        }
        const cell = answer.findIndex((s, i) => s && state.marks[i] !== STAR);
        return { answerOnly: true, input: { type: 'mark', cell, value: STAR }, cells: [cell], message: `${cellName(puzzle, cell)}は星です` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'mark', cell: randomInt(random, puzzle.regions.length), value: randomInt(random, 3) };
    },

    render
};

export default starBattle;
