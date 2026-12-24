/**
 * スタチューパーク
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ。ヒントは、まちがった印を消し、理屈（置き方の候補を減らす決まり）で決まるマスを、理由と一緒に示す
 * ヒントの cells は、印を付ける（消す）マスの番号と、理由になるマス { why: 番号 }
 * やさしいは 5×5・3種類、ふつうは 6×6・4種類、むずかしいは 7×7・5種類（I・L・O・T・S）のテトロミノ
 */

import { generate, countSolutions, deduce, deducePruned, deduceTrial, isSolution, validPuzzle, blackGridOf, blackGroups, groupsOf, neighborsOf, EMPTY, PAINT, DOT, CLUE_NONE, CLUE_WHITE, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

// 答えの盤（塗るマスが 1）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function solutionGrid(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1).grids[0] ?? null);
    }
    return solutionCache.get(key);
}

const validState = (puzzle, state) => Array.isArray(state?.cells) && state.cells.length === puzzle.clues.length
    && state.cells.every(v => v === EMPTY || v === PAINT || v === DOT);

// 決まりごとの文
function ruleText(step) {
    const name = step.type;
    switch (step.rule) {
        case 'none': return '白丸や置いた形をよけると、どの形もここには置けません。塗りません';
        case 'must': return `${name} は、どこに置いてもこのマスを通ります。塗ります`;
        case 'cover': return '点線の黒マスを含む置き方は、どれもこのマスを通ります。塗ります';
        case 'beside': return '点線の黒マスを含む置き方は、どれもここに接します。塗りません';
        case 'near': return `${name} は、どこに置いてもこのマスに接します。塗りません`;
        default: return 'ここを塗ると、塗らないマスがつながらなくなります。塗りません';
    }
}

// 仮に決めると行き詰まるときの文
function trialText(found) {
    const { stuck, value, cell } = found;
    // 置けなくなる黒いマスは、点線で示す（仮に決めるマス自身なら、点線はないので「このマス」）。仮の盤で黒くなるマスは、今の盤では黒くないこともある
    const where = stuck.cell === cell ? 'このマス' : '点線のマス';
    const lost = stuck.type ? `${stuck.type} の置き場がなくなります` : stuck.split ? '塗らないマスが分かれます' : `${where}を含む形が置けなくなります`;
    return value === PAINT ? `このマスを塗らないと、数手先で${lost}。塗ります` : `このマスを塗ると、数手先で${lost}。塗りません`;
}

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}・${SPECS[difficulty].count}種類`;

const statuePark = {
    id: 'statue-park',
    name: 'スタチューパーク',
    rules: [
        '盤の下に、使うテトロミノ（4マスの形）の一覧があります。マスを黒く塗って、一覧のテトロミノを、回しても裏返してもよいので、ちょうど1つずつ置きましょう。塗ったマスは、一覧の形のどれかにまとまり、各形がちょうど1つになります。',
        'テトロミノどうしは、たて・よこに接してはいけません（ななめに触れるのはよい）。塗らないマスは、すべてたて・よこにつながります。',
        '黒い丸のマスは必ず塗り、白い丸のマスは塗りません。丸のマスは、はじめから決まっています。'
    ],
    controls: '下の「塗る」「・」で付けるものを選び、マスを押すかなぞります。同じ印のマスを押すと消えます。塗らないとわかったマスには「・」を付けておけます。',
    controlsShort: '下で「塗る」「・」を選び、なぞる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分：1つの理屈で決まるマス）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 6.5,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, grids } = countSolutions(puzzle, limit);
        const grid = grids[0];
        return { count, solution: grid ? { cells: grid.map((v, i) => (puzzle.clues[i] !== CLUE_NONE ? EMPTY : v ? PAINT : DOT)) } : null };
    },

    initialState: (puzzle) => ({ cells: new Array(puzzle.clues.length).fill(EMPTY) }),

    applyInput(puzzle, state, input) {
        if (!input || !Array.isArray(input.cells) || ![EMPTY, PAINT, DOT].includes(input.value)) return state;
        if (!input.cells.every(cell => Number.isInteger(cell) && cell >= 0 && cell < puzzle.clues.length)) return state;
        // 丸のマスには印を付けられない
        const targets = input.cells.filter(cell => puzzle.clues[cell] === CLUE_NONE && state.cells[cell] !== input.value);
        if (!targets.length) return state;
        const cells = state.cells.slice();
        targets.forEach(cell => { cells[cell] = input.value; });
        return { cells };
    },

    // 解けたか（塗ったマスを黒、ほかを白として、決まりをすべて満たす）と、まちがいの見えるマス
    // （一覧にない形・同じ形が2つ・大きすぎるかたまり・もう伸びられない小さなかたまり・つながらなくなった白いマス）
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { width, height, clues, pieces } = puzzle;
        const marks = state.cells;
        const nb = neighborsOf(width, height);
        const black = blackGridOf(puzzle, marks);
        const errors = new Set();
        const groups = blackGroups(puzzle, black);
        const used = {};
        groups.forEach(g => { if (g.type) used[g.type] = (used[g.type] ?? 0) + 1; });
        for (const g of groups) {
            const wrong = g.cells.length > 4
                || (g.cells.length === 4 && (!g.type || !pieces.includes(g.type) || used[g.type] > 1))
                || (g.cells.length < 4 && !g.cells.some(c => nb[c].some(next => !black[next] && clues[next] === CLUE_NONE && marks[next] === EMPTY)));
            if (wrong) g.cells.forEach(c => errors.add(c));
        }
        // 白い丸・白い印が、塗ったマスで2つ以上に分かれている
        const known = (i) => clues[i] === CLUE_WHITE || (clues[i] === CLUE_NONE && marks[i] === DOT);
        const parts = groupsOf(width, height, c => !black[c]).filter(g => g.some(known));
        if (parts.length > 1) parts.forEach(g => g.filter(known).forEach(c => errors.add(c)));
        return { solved: isSolution(puzzle, black), errors: [...errors].sort((a, b) => a - b) };
    },

    // 次の一手：まちがった印があれば消す。なければ、理屈で決まるマスを示す（決まらなければ答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || statuePark.check(puzzle, state).solved) return null;
        const answer = solutionGrid(puzzle);
        if (!answer) return null;
        const wrong = [];
        state.cells.forEach((v, cell) => {
            if (puzzle.clues[cell] !== CLUE_NONE ? v !== EMPTY : (v === PAINT && !answer[cell]) || (v === DOT && answer[cell])) wrong.push(cell);
        });
        if (wrong.length) return { input: { cells: wrong, value: EMPTY }, cells: wrong, message: 'まちがった印があります。消しましょう' };
        const show = (cells, value, message, why = []) => ({
            input: { cells, value }, cells: [...cells, ...why.filter(x => !cells.includes(x)).map(x => ({ why: x }))], message
        });
        const step = deduce(puzzle, state.cells) ?? deducePruned(puzzle, state.cells);
        if (step) {
            // 答えと食い違う決まりは出さない（理屈は正しい推論なので、起きないはずの安全網）
            const cells = step.cells.filter(c => Boolean(answer[c]) === (step.value === PAINT));
            if (cells.length) {
                const message = step.pruned ? `行き詰まる置き方を除くと、${ruleText(step)}` : ruleText(step);
                return show(cells, step.value, message, step.from === undefined ? [] : [step.from]);
            }
        }
        const found = deduceTrial(puzzle, state.cells);
        if (found && Boolean(answer[found.cell]) === (found.value === PAINT)) {
            return show([found.cell], found.value, trialText(found), found.stuck.cell === undefined ? [] : [found.stuck.cell]);
        }
        const open = (i) => puzzle.clues[i] === CLUE_NONE && state.cells[i] === EMPTY;
        const cell = state.cells.findIndex((v, i) => open(i) && answer[i]);
        const target = cell >= 0 ? cell : state.cells.findIndex((v, i) => open(i));
        if (target < 0) return null;
        const value = answer[target] ? PAINT : DOT;
        return { ...show([target], value, value === PAINT ? 'ここは塗るマスです' : 'ここは塗らないマス（・）です'), answerOnly: true };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { cells: [randomInt(random, puzzle.clues.length)], value: randomInt(random, 3) };
    },

    render
};


export default statuePark;
