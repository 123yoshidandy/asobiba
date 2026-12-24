/**
 * スグル（Suguru）
 * 盤は太い線でブロックに分かれている。n マスのブロックには 1〜n を1つずつ入れる。
 * 縦・横・斜めに隣りあう8マスには、同じ数字を置かない。いくつかのマスには、はじめから数字がある
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5、ふつうは 6×6、むずかしいは 7×7（数字のヒントの数もだんだん減る）。どれも、候補をしぼっていけば解ける
 */

import { generate, countSolutions, judge, singleDeductions, solutionOf, geometry, SPECS, MAX_BLOCK } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    if (!Number.isInteger(size) || size < 2 || size > 9) return false;
    const n = size * size;
    if (!Array.isArray(puzzle.blocks) || puzzle.blocks.length !== n || !Array.isArray(puzzle.givens) || puzzle.givens.length !== n) return false;
    if (!puzzle.blocks.every(b => Number.isInteger(b) && b >= 0 && b < n)) return false;
    const counts = new Map();
    for (const b of puzzle.blocks) counts.set(b, (counts.get(b) ?? 0) + 1);
    // ブロックの番号は 0 からの連番で、1ブロックは MAX_BLOCK マスまで
    if ([...counts.keys()].some(b => b >= counts.size) || [...counts.values()].some(c => c > MAX_BLOCK)) return false;
    return puzzle.givens.every((g, i) => Number.isInteger(g) && g >= 0 && g <= counts.get(puzzle.blocks[i]));
};
const validState = (puzzle, state) => Array.isArray(state?.values) && state.values.length === puzzle.blocks.length
    && state.values.every(v => Number.isInteger(v) && v >= 0 && v <= 9);

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;

// ヒントの理由（1手で決まるマス）
function deductionMessage(puzzle, item) {
    if (item.rule === 'naked') {
        return `このマスは、同じブロックの数字と、まわり8マスの数字をのぞくと、入れられる数字が ${item.value} だけです`;
    }
    return `このブロックの ${item.value} は、ほかのマスには入れられません（ほかのマスは、もう数字が入っているか、まわりに ${item.value} があります）。だから、ここが ${item.value} です`;
}

const suguru = {
    id: 'suguru',
    name: 'スグル',
    rules: [
        '盤は、太い線で、いくつかのブロックに分かれています。n マスのブロックには、1 から n までの数字を、1つずつ入れます（3マスなら 1・2・3、1マスなら 1）。',
        '縦・横・ななめを問わず、となりあうマス（まわりの8マス）に、同じ数字を置いてはいけません。ブロックがちがっていても同じです。',
        '色のついたマスは、はじめから入っている数字で、動かせません。ブロックの数字が、あと1つ足りないときや、まわりに同じ数字があって入れられないマスが多いときが、決め手です。',
        '答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押して選び、下の数字のボタンで入れます（もう一度同じ数字を押すと消えます）。',
    controlsShort: 'マスを選び、下の数字で入れる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.6,
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = countSolutions(puzzle, limit);
        return { count, solution: solution ? { values: solution } : null };
    },

    initialState: (puzzle) => ({ values: puzzle.givens.slice() }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'set') return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.blocks.length) return state;
        if (!Number.isInteger(value) || value < 0) return state;
        // はじめからある数字は動かせない。ブロックの大きさを超える数字は入れられない
        if (puzzle.givens[cell] > 0) return state;
        const cap = puzzle.blocks.filter(b => b === puzzle.blocks[cell]).length;
        if (value > cap) return state;
        if (state.values[cell] === value) return state;
        const values = state.values.slice();
        values[cell] = value;
        return { values };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        return judge(puzzle, state);
    },

    // 次の一手：答えとちがう数字があれば消す。なければ、候補が1つに決まるマスを理由つきで示す
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || suguru.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const wrong = state.values.findIndex((v, i) => v > 0 && v !== answer[i]);
        if (wrong >= 0) {
            return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: 'この数字はちがいます。消しましょう' };
        }
        const found = singleDeductions(puzzle, state.values);
        // 同じブロックの中で入るマスが1つだけの数字より、候補が1つのマスを先に（なければ、そのブロックの数字）
        const pick = found.find(d => d.rule === 'naked') ?? found[0];
        if (pick) {
            return { input: { type: 'set', cell: pick.cell, value: pick.value }, cells: [pick.cell, ...pick.from], message: deductionMessage(puzzle, pick) };
        }
        // 決まるマスが見つからないとき：答えのマスのうち、まわりに数字が多いものを示す
        const geo = geometry(puzzle);
        let cell = -1;
        let best = -1;
        state.values.forEach((v, i) => {
            if (v > 0) return;
            const filled = [...geo.mates[i], ...geo.around[i]].filter(j => state.values[j] > 0).length;
            if (filled > best) { best = filled; cell = i; }
        });
        return { answerOnly: true, input: { type: 'set', cell, value: answer[cell] }, cells: [cell], message: `${cellName(puzzle, cell)}は ${answer[cell]} です` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'set', cell: randomInt(random, puzzle.blocks.length), value: randomInt(random, MAX_BLOCK + 1) };
    },

    render
};

export default suguru;
