/**
 * キラーナンプレ（キラーサドク）
 * 数独のルール（行・列・枠に 1〜N が1つずつ）に加えて、点線で囲んだ「ケージ」の数字の合計が、角の数字になる。同じケージに同じ数字は使えない
 * 問題・状態・入力の形は logic.js の先頭。解は1つ。やさしい＝6×6の入門盤（数字あり）・ふつう＝9×9（数字が少しある）・むずかしい＝9×9（数字なし）
 * ステージは、難しさごとに10面（stages.js）
 */

import { generate, countSolutions, geometry, filledGrid, cageIndex, cageStates, nextDeduction, combosText, cageBroken, variantSeed, variantOfSeed } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

// 答え（数字の盤）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function solutionGrid(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1).grid);
    }
    return solutionCache.get(key);
}

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    if (!(Number.isInteger(size) && size >= 4 && size <= 9 && Number.isInteger(puzzle.boxWidth) && Number.isInteger(puzzle.boxHeight)
        && puzzle.boxWidth * puzzle.boxHeight === size && size % puzzle.boxWidth === 0)) return false;
    const n = size * size;
    if (!(Array.isArray(puzzle.givens) && puzzle.givens.length === n && puzzle.givens.every(g => Number.isInteger(g) && g >= 0 && g <= size))) return false;
    if (!Array.isArray(puzzle.cages)) return false;
    const seen = new Set();
    for (const cage of puzzle.cages) {
        if (!cage || ![undefined, '-', '*'].includes(cage.op) || (cage.op === '-' && cage.cells?.length !== 2) || !Number.isInteger(cage.sum) || !Array.isArray(cage.cells) || !cage.cells.length) return false;
        for (const cell of cage.cells) {
            if (!Number.isInteger(cell) || cell < 0 || cell >= n || seen.has(cell)) return false;
            seen.add(cell);
        }
    }
    return seen.size === n;
};
const validState = (puzzle, state) => {
    const n = puzzle.size * puzzle.size;
    return Array.isArray(state?.values) && state.values.length === n && Array.isArray(state.notes) && state.notes.length === n
        && state.values.every(v => Number.isInteger(v) && v >= 0 && v <= puzzle.size)
        && state.notes.every(v => Number.isInteger(v) && v >= 0);
};

const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;
const killerSudoku = {
    id: 'killer-sudoku',
    name: 'キラーナンプレ',
    rules: [
        'マスに 1 から盤の大きさまでの数字を入れます（6×6 なら 1〜6、9×9 なら 1〜9）。ふつうのナンプレと同じで、どの行（よこ）・列（たて）・太い線で囲んだ枠にも、同じ数字が1つずつ入ります。',
        '盤は、点線で囲んだ「ケージ」に分かれています（2〜5マス）。ケージの角の小さな数字は、そのケージの中の数字の合計です。同じケージの中で、同じ数字は使えません。',
        '最初から入っている数字は、変えられません（むずかしいでは、数字はありません。大きさ「計算まぜ」だけは、むずかしいにも少しあります）。答えが1つだけになるように作ってあります。当てずっぽうはいりません。',
        '大きさは「大きさ」で選べます。「ふつう」は、やさしいが 6×6、ふつう・むずかしいが 9×9 です。「6×6」は、どの難しさも 6×6 の短い盤です（難しいほど、最初の数字が少なくなります）。',
        '「計算まぜ」は 9×9 の盤で、一部のケージの角に記号が付きます。「−3」は2マスの差が 3、「×12」はケージの数字をかけると 12 です。記号のない数字は合計です。どのケージも、同じ数字は使えません。'
    ],
    controls: 'マスを押して選び、下の数字のボタンで入れます。「メモ」にすると、候補の数字を小さく書いておけます。「消す」で選んだマスを消します。マスを選ぶと、そのケージの合計と、あといくつ足りないかが盤の下に出ます。',
    controlsShort: 'マスを選び、下の数字で入れる',
    difficulties: { easy: '数字が多い入門', normal: '数字が少しある', hard: '数字がいちばん少ない' },
    // CPU が1手（ヒント1つ分：数字1つ）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2.0,
    variants: {
        label: '大きさ',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'six', label: '6×6' }, { id: 'mix', label: '計算まぜ' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    // 遊び方の図（examples.js）
    examples,

    // ステージ（面を選ぶ・順に進む）
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, grid } = countSolutions(puzzle, limit);
        return {
            count,
            solution: grid ? { values: grid.map((d, i) => (puzzle.givens[i] ? 0 : d)), notes: new Array(grid.length).fill(0) } : null
        };
    },

    initialState: (puzzle) => ({ values: new Array(puzzle.givens.length).fill(0), notes: new Array(puzzle.givens.length).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || (input.type !== 'set' && input.type !== 'note')) return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.givens.length || puzzle.givens[cell]) return state;
        if (!Number.isInteger(value) || value < 0 || value > puzzle.size) return state;
        if (input.type === 'note') {
            if (value === 0 || state.values[cell]) return state;
            const notes = state.notes.slice();
            notes[cell] ^= 1 << value;
            return { values: state.values, notes };
        }
        if (state.values[cell] === value && !state.notes[cell]) return state;
        const values = state.values.slice();
        values[cell] = value;
        const notes = state.notes.slice();
        notes[cell] = 0;
        // 書いた数字は、同じ行・列・枠のメモから外す
        if (value) {
            const bit = 1 << value;
            for (const p of geometry(puzzle).peers[cell]) notes[p] &= ~bit;
            // 同じケージのメモからも外す。cageNotes の付かない入力（前に記録した手）は、そのままの結果で再現する
            if (input.cageNotes) for (const p of puzzle.cages[cageIndex(puzzle)[cell]].cells) notes[p] &= ~bit;
        }
        return { values, notes };
    },

    // 解けたか（すべて埋まり、重なりも合計のまちがいもない）と、まちがっている書いたマス
    // まちがい：同じ行・列・枠に同じ数字がある／同じケージに同じ数字がある／ケージの合計が多すぎる（全部埋まって合わない）
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometry(puzzle);
        const grid = filledGrid(puzzle, state.values);
        const bad = new Set();
        const markDuplicates = (cells) => {
            const seen = new Map();
            for (const cell of cells) {
                const d = grid[cell];
                if (!d) continue;
                if (seen.has(d)) {
                    bad.add(cell);
                    bad.add(seen.get(d));
                } else seen.set(d, cell);
            }
        };
        for (const unit of geo.units) markDuplicates(unit.cells);
        for (const cage of puzzle.cages) {
            markDuplicates(cage.cells);
            if (cage.op) {
                if (cageBroken(grid, cage)) cage.cells.forEach(c => bad.add(c));
                continue;
            }
            const sum = cage.cells.reduce((s, c) => s + grid[c], 0);
            const full = cage.cells.every(c => grid[c]);
            if (sum > cage.sum || (full && sum !== cage.sum)) cage.cells.forEach(c => bad.add(c));
        }
        const errors = [...bad].filter(cell => !puzzle.givens[cell]).sort((a, b) => a - b);
        return { solved: !bad.size && grid.every(Boolean), errors };
    },

    // 次の一手：まちがった数字があれば消す。なければ、理屈で決まるマスを理由つきで示す（理屈で決まらなければ、答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || killerSudoku.check(puzzle, state).solved) return null;
        const answer = solutionGrid(puzzle);
        if (!answer) return null;
        const wrong = state.values.findIndex((v, i) => v && !puzzle.givens[i] && v !== answer[i]);
        if (wrong >= 0) {
            return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: 'この数字はちがいます。消しましょう' };
        }
        const grid = filledGrid(puzzle, state.values);
        const found = nextDeduction(puzzle, grid);
        if (found && found.value === answer[found.cell]) {
            return { input: { type: 'set', cell: found.cell, value: found.value, cageNotes: true }, cells: [found.cell], message: found.message };
        }
        // 理屈では決まらない：空きの中で、候補がいちばん少ないマスを、答えで示す
        const geo = geometry(puzzle);
        const states = cageStates(puzzle, grid);
        const owner = cageIndex(puzzle);
        let best = -1;
        let bestCount = 99;
        grid.forEach((d, i) => {
            if (d) return;
            let used = 0;
            for (const p of geo.peers[i]) if (grid[p]) used |= 1 << grid[p];
            let count = 0;
            for (let v = 1; v <= puzzle.size; v++) if (!(used & (1 << v)) && states[owner[i]].allowed & (1 << v)) count++;
            if (count < bestCount) { best = i; bestCount = count; }
        });
        const state0 = states[owner[best]];
        const why = state0.combos.length ? `このケージは ${combosText(state0.combos)} のどれかですが、` : '';
        return { input: { type: 'set', cell: best, value: answer[best], cageNotes: true }, cells: [best], message: `${cellName(puzzle, best)}は ${answer[best]} です（${why}理屈だけでは決めにくいので、答えを1つ示します）` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const cell = randomInt(random, puzzle.givens.length);
        if (random() < 0.2) return { type: 'note', cell, value: 1 + randomInt(random, puzzle.size) };
        return { type: 'set', cell, value: randomInt(random, puzzle.size + 1) };
    },

    render
};

export default killerSudoku;
