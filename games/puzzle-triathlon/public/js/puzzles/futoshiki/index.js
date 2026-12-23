// games/futoshiki からコピーしたファイル。ここでは直さず、games/futoshiki で直してから同期する
/**
 * 不等式（フトシキ）
 * N×N のマスに 1〜N を、どの行・列にも同じ数字が重ならないように入れる。マスの間の不等号（＜＞）も守る。最初から入っている数字もある
 * 問題・状態・入力の形は logic.js の先頭。理屈だけで解ける問題だけを作るので、解は1つで、ヒントも「なぜそうなるか」を説明できる
 * やさしいは 4×4、ふつうは 5×5、むずかしいは 6×6（数字が少なく、不等号が頼り）
 * ステージは、難しさごとに10面（stages.js。数字と不等号が少ない順に並べたもの）
 */

import {
    generate, countSolutions, geometry, filledGrid, violations, nextDeduction, adjacent, directionName, SPECS
} from './logic.js';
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
    return Number.isInteger(size) && size >= 2 && size <= 9
        && Array.isArray(puzzle.givens) && puzzle.givens.length === size * size
        && puzzle.givens.every(g => Number.isInteger(g) && g >= 0 && g <= size)
        && Array.isArray(puzzle.lt)
        && puzzle.lt.every(pair => Array.isArray(pair) && pair.length === 2
            && pair.every(cell => Number.isInteger(cell) && cell >= 0 && cell < size * size) && adjacent(size, pair[0], pair[1]));
};
const validState = (puzzle, state) => {
    const n = puzzle.size * puzzle.size;
    return Array.isArray(state?.values) && state.values.length === n && Array.isArray(state.notes) && state.notes.length === n
        && state.values.every(v => Number.isInteger(v) && v >= 0 && v <= puzzle.size)
        && state.notes.every(v => Number.isInteger(v) && v >= 0);
};

const cellName = (puzzle, cell) => `上から${Math.floor(cell / puzzle.size) + 1}行目・左から${(cell % puzzle.size) + 1}列目`;
const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;
const list = (digits) => digits.join('・');

// ヒントの理由：決まったマス（cell）の候補が、なぜ value だけになったか
// 同じ行・列にある数字と、不等号（相手のマスの最大・最小）から外れた数字を、短い文にする
function reasonFor(puzzle, grid, events, cell, value) {
    const geo = geometry(puzzle.size);
    const used = new Set();
    for (const p of geo.peers[cell]) if (grid[p]) used.add(grid[p]);
    // 不等号ごとに、いちばんきつい範囲（外れた数字のうち、最大・最小）を1つだけ
    const byOther = new Map();
    for (const event of events) {
        if (event.cell !== cell) continue;
        const prev = byOther.get(event.other);
        if (!prev || (event.side === 'smaller' ? event.bound < prev.bound : event.bound > prev.bound)) byOther.set(event.other, event);
    }
    const parts = [];
    for (const [other, event] of byOther) {
        const dir = directionName(puzzle.size, cell, other);
        if (event.side === 'smaller') parts.push(`${dir}のマスより小さく、${dir}のマスは ${event.bound} 以下なので ${event.bound - 1} 以下`);
        else parts.push(`${dir}のマスより大きく、${dir}のマスは ${event.bound} 以上なので ${event.bound + 1} 以上`);
    }
    const rowCol = used.size ? `同じ行・列に ${list([...used].sort((a, b) => a - b))} があり` : '';
    if (!parts.length) return `${rowCol || '候補をしぼると'}、このマスに入るのは ${value} だけです`;
    return `${rowCol ? `${rowCol}、` : ''}${parts.join('、')}。だからこのマスは ${value} しか入りません`;
}

const futoshiki = {
    id: 'futoshiki',
    name: '不等式',
    rules: [
        'マスに 1 から盤の大きさまでの数字を入れます（4×4 なら 1〜4、6×6 なら 1〜6）。どの行（よこ）・列（たて）にも、同じ数字が1つずつ入ります。',
        'マスとマスの間の不等号（＜＞）も守ります。とがったほうが小さい数字、ひらいたほうが大きい数字です（たとえば 2 ＜ 4。たての記号も同じで、とがったほうが小さい数字です）。',
        '最初から入っている数字は、変えられません。それとあわせて、答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押して選び、下の数字のボタンで入れます。「メモ」にすると、候補の数字を小さく書いておけます。「消す」で選んだマスを消します。マスの間の記号を押すと、その意味が出ます。',
    controlsShort: 'マスを選び、下の数字で入れる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: `${sizeLabel('hard')}（数字が少なめ）` },
    // CPU が1手（ヒント1つ分：数字1つ）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 4.5,
    // 遊び方の図（examples.js）
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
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
        // 書いた数字は、同じ行・列のメモから外す
        if (value) {
            const bit = 1 << value;
            for (const p of geometry(puzzle.size).peers[cell]) notes[p] &= ~bit;
        }
        return { values, notes };
    },

    // 解けたか（すべて埋まり、同じ数字の重なりも不等号の違反もない）と、まちがっている書いたマス
    // まちがい：同じ行・列に同じ数字がある、または不等号に反している（書いたマスだけ。最初からある数字は赤くしない）
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometry(puzzle.size);
        const grid = filledGrid(puzzle, state.values);
        const bad = new Set();
        for (const unit of geo.units) {
            const seen = new Map();
            for (const cell of unit.cells) {
                const d = grid[cell];
                if (!d) continue;
                if (seen.has(d)) {
                    bad.add(cell);
                    bad.add(seen.get(d));
                } else seen.set(d, cell);
            }
        }
        const broken = violations(puzzle, grid);
        for (const [a, b] of broken) { bad.add(a); bad.add(b); }
        const errors = [...bad].filter(cell => !puzzle.givens[cell]).sort((a, b) => a - b);
        return { solved: !bad.size && grid.every(Boolean), errors };
    },

    // 次の一手：まちがった数字があれば消す。なければ、理屈で決まるマスを理由つきで示す（理屈で決まらなければ、答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || futoshiki.check(puzzle, state).solved) return null;
        const answer = solutionGrid(puzzle);
        if (!answer) return null;
        const wrong = state.values.findIndex((v, i) => v && !puzzle.givens[i] && v !== answer[i]);
        if (wrong >= 0) {
            return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: 'この数字はちがいます。消しましょう' };
        }
        const grid = filledGrid(puzzle, state.values);
        const { placement, events } = nextDeduction(puzzle, grid);
        if (placement) {
            const { cell, value, kind, unit } = placement;
            let message;
            if (kind === 'naked') message = reasonFor(puzzle, grid, events, cell, value);
            else {
                const where = unit.kind === 'row' ? `上から${unit.index + 1}行目` : `左から${unit.index + 1}列目`;
                const viaSigns = events.some(e => e.value === value && unit.cells.includes(e.cell));
                message = `${where}で ${value} が入れるのは、このマスだけです${viaSigns ? '（ほかのマスは、不等号から ' + value + ' が入りません）' : '（ほかのマスには、同じ行・列の数字があります）'}`;
            }
            return { input: { type: 'set', cell, value }, cells: [cell], message };
        }
        // 理屈では決まらない（問題が理屈で解けない・ステージ外の問題など）：空きのマスの先頭を、答えで示す
        const best = grid.findIndex(d => !d);
        return { answerOnly: true, input: { type: 'set', cell: best, value: answer[best] }, cells: [best], message: `${cellName(puzzle, best)}は ${answer[best]} です` };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const cell = randomInt(random, puzzle.givens.length);
        if (random() < 0.2) return { type: 'note', cell, value: 1 + randomInt(random, puzzle.size) };
        return { type: 'set', cell, value: randomInt(random, puzzle.size + 1) };
    },

    render
};

export default futoshiki;
