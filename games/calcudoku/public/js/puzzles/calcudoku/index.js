/**
 * 計算ナンプレ（カルクドク）
 * N×N の盤に 1〜N を入れる。どの行・列にも同じ数字は1つずつ。盤は太い線で「枠」に分かれ、枠の角の目標の数と計算（+−×÷）に、枠の中の数字が合う
 * 問題・状態・入力の形は logic.js の先頭。解は1つ。やさしい＝4×4（足し算と引き算・1マスの枠が多い）・ふつう＝5×5（四則）・むずかしい＝6×6（四則・大きな枠）
 */

import { generate, countSolutions, prepare, domains, nextDeduction, SPECS, OPS, HIDDEN_OP, variantSeed, variantOfSeed } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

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
    if (!(Number.isInteger(size) && size >= 3 && size <= 7) || !Array.isArray(puzzle.cages)) return false;
    const n = size * size;
    const seen = new Set();
    for (const cage of puzzle.cages) {
        if (!cage || !(OPS.includes(cage.op) || (cage.op === HIDDEN_OP && puzzle.variant === 'noop')) || !Number.isInteger(cage.target) || !Array.isArray(cage.cells)) return false;
        if (!cage.cells.length || cage.cells.length > 6 || (cage.op === '=') !== (cage.cells.length === 1)) return false;
        if ((cage.op === '−' || cage.op === '÷') && cage.cells.length !== 2) return false;
        for (const cell of cage.cells) {
            if (!Number.isInteger(cell) || cell < 0 || cell >= n || seen.has(cell)) return false;
            seen.add(cell);
        }
    }
    return seen.size === n;
};
const validState = (puzzle, state) => {
    const n = puzzle.size * puzzle.size;
    return Boolean(state) && Array.isArray(state.values) && state.values.length === n && state.values.every(v => Number.isInteger(v) && v >= 0 && v <= puzzle.size)
        && Array.isArray(state.notes) && state.notes.length === n && state.notes.every(v => Number.isInteger(v) && v >= 0);
};

const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;
const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;

const calcudoku = {
    id: 'calcudoku',
    name: '計算ナンプレ',
    rules: [
        'マスに 1 から盤の大きさまでの数字を入れます（4×4 なら 1〜4、6×6 なら 1〜6）。どの行（よこ）にも、どの列（たて）にも、同じ数字は1つずつしか入りません。',
        '盤は、太い線で「枠」に分かれています。枠の左上の角に、目標の数と計算が書いてあります。枠の中の数字を、その計算で目標の数にします。「7+」は足して 7、「12×」は掛けて 12、「2−」は大きいほうから小さいほうを引いて 2、「3÷」は大きいほうを小さいほうで割って 3 です（引き算と割り算は2マスの枠だけ）。数字だけの枠は1マスで、その数字がそのまま入ります。',
        '同じ行・列に並んでいなければ、同じ枠の中で同じ数字を使ってもかまいません。答えが1つだけになるように作ってあります。当てずっぽうはいりません。',
        'タイトル画面の「盤」で「記号なし」を選ぶと、枠には目標の数だけが書かれます。足し算・掛け算・引き算・割り算のどれを使うかは、自分で考えます（引き算と割り算は2マスの枠だけ）。'
    ],
    controls: 'マスを押して選び、下の数字のボタンで入れます。「メモ」にすると、候補の数字を小さく書いておけます。「消す」で選んだマスを消します。マスを選ぶと、その枠の計算が盤の下に出ます。',
    controlsShort: 'マスを選び、下の数字で入れる',
    difficulties: { easy: `${sizeLabel('easy')}（足し算と引き算）`, normal: `${sizeLabel('normal')}（四則）`, hard: `${sizeLabel('hard')}（四則・大きな枠）` },
    // CPU が1手（ヒント1つ分：数字1つ）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 4.5,
    variants: {
        label: '盤',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'noop', label: '記号なし' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, grid } = countSolutions(puzzle, limit);
        return {
            count,
            solution: grid ? { values: grid.slice(), notes: new Array(grid.length).fill(0) } : null
        };
    },

    initialState: (puzzle) => ({ values: new Array(puzzle.size * puzzle.size).fill(0), notes: new Array(puzzle.size * puzzle.size).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || (input.type !== 'set' && input.type !== 'note')) return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.size * puzzle.size) return state;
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
        // 書いた数字は、同じ行・列のメモから外す
        if (value) {
            const bit = 1 << value;
            const row = Math.floor(cell / puzzle.size);
            const col = cell % puzzle.size;
            for (let k = 0; k < puzzle.size; k++) {
                notes[row * puzzle.size + k] &= ~bit;
                notes[k * puzzle.size + col] &= ~bit;
            }
        }
        return { values, notes };
    },

    // 解けたか（すべて埋まり、まちがいがない）と、まちがっている書いたマス
    // まちがい：同じ行・列に同じ数字がある／枠の計算が、もう目標にならない（どの数字を入れても合わなくなった・全部埋まって合わない）
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { size } = puzzle;
        const grid = state.values;
        const bad = new Set();
        for (let k = 0; k < size; k++) {
            for (const line of [Array.from({ length: size }, (_, j) => k * size + j), Array.from({ length: size }, (_, j) => j * size + k)]) {
                const seen = new Map();
                for (const cell of line) {
                    const d = grid[cell];
                    if (!d) continue;
                    if (seen.has(d)) { bad.add(cell); bad.add(seen.get(d)); } else seen.set(d, cell);
                }
            }
        }
        for (const cage of prepare(puzzle).cages) {
            const ok = cage.tuples.some(tuple => cage.cells.every((c, i) => !grid[c] || grid[c] === tuple[i]));
            if (!ok) cage.cells.forEach(c => { if (grid[c]) bad.add(c); });
        }
        const errors = [...bad].sort((a, b) => a - b);
        return { solved: !bad.size && grid.every(Boolean), errors };
    },

    // 次の一手：まちがった数字があれば消す。なければ、理屈で決まるマスを理由つきで示す（理屈で決まらなければ、答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || calcudoku.check(puzzle, state).solved) return null;
        const answer = solutionGrid(puzzle);
        if (!answer) return null;
        const wrong = state.values.findIndex((v, i) => v && v !== answer[i]);
        if (wrong >= 0) {
            return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: 'この数字はちがいます。消しましょう' };
        }
        const grid = state.values.slice();
        const found = nextDeduction(puzzle, grid);
        if (found && found.value === answer[found.cell]) {
            return { input: { type: 'set', cell: found.cell, value: found.value }, cells: [found.cell], message: found.message };
        }
        // 理屈では決まらない：空きの中で、候補がいちばん少ないマスを、答えで示す
        const dom = domains(puzzle, grid);
        let best = grid.findIndex(d => !d);
        let bestCount = 99;
        grid.forEach((d, i) => {
            if (d || !dom) return;
            let count = 0;
            for (let v = 1; v <= puzzle.size; v++) if (dom[i] & (1 << v)) count++;
            if (count < bestCount) { best = i; bestCount = count; }
        });
        return { input: { type: 'set', cell: best, value: answer[best] }, cells: [best], message: `${cellName(puzzle, best)}は ${answer[best]} です（理屈だけでは決めにくいので、答えを1つ示します）` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const cell = randomInt(random, puzzle.size * puzzle.size);
        if (random() < 0.2) return { type: 'note', cell, value: 1 + randomInt(random, puzzle.size) };
        return { type: 'set', cell, value: randomInt(random, puzzle.size + 1) };
    },

    render
};

export default calcudoku;
