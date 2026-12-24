/**
 * もちころ
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つで、ヒントは理屈で決まるマスと、その理由のマスを示す
 * ヒントの cells（光らせるもの）は、決まるマスの番号と、理由の { k: 'basis', i: マス }
 * やさしいは 5×5、ふつうは 7×7（モチの角のつながりを使う理屈が要る）、むずかしいは 9×9
 */

import { generate, countSolutions, deduce, isSolution, neighborsOf, squaresOf, groupsOf, cornerGroups, boundsOf, cellsOfBounds, validPuzzle, EMPTY, WALL, DOT, INPUT_VERSION, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

// 答えの盤の値（logic.js と同じ）：0 白（モチ）・1 黒
const WHITE_CELL = 0;
const BLACK_CELL = 1;

// 答え（0・1 の盤）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function solutionGrid(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1).grid);
    }
    return solutionCache.get(key);
}

const validState = (puzzle, state) => Array.isArray(state?.cells) && state.cells.length === puzzle.numbers.length
    && state.cells.every(v => v === EMPTY || v === WALL || v === DOT);

// 仮に置いたときの行き詰まり方（trial の dead）。点線は理由のマス
const DEAD_ENDS = {
    number: '点線の数字のモチを置ける所がなくなります',
    box: '点線の所で、白が長方形に閉じられなくなります',
    square: '点線の所で、黒が 2×2 にかたまります',
    link: '点線のモチが、ほかのモチと角でつながらなくなります'
};
// ヒントの文（deduce の reason ごと）。光るマスが決まるマス、点線が理由のマス
const MESSAGES = {
    numberOnly: ({ n }) => `点線の ${n} のモチは、置き方が1通りしかありません。光るマスは白（・）です`,
    numberAll: ({ n }) => `点線の ${n} のモチは、どの置き方でも、光るマスを通ります。白（・）です`,
    numberClosed: ({ n }) => `点線の ${n} のモチは、これで形が決まります。となりのマスは黒です`,
    numberSide: ({ n }) => `点線の ${n} のモチは、どの置き方でも、光るマスがすぐ外側に来ます。黒です`,
    boxFill: () => 'モチは長方形です。点線の白を長方形に閉じるには、光るマスも白（・）です',
    boxSide: () => '点線の黒があるので、点線の白はこちら側に広がれません（長方形でなくなります）。光るマスは黒です',
    boxCorner: () => '光るマスを白にすると、点線の白と L の形につながり、長方形になりません。黒です',
    square: () => '点線の3つが黒なので、光るマスまで黒にすると 2×2 にかたまります。白（・）です',
    linkNeed: () => 'モチはすべて角でつながります。光るマスを黒にすると、点線のモチがほかのモチと切り離されます。白（・）です',
    linkCut: () => '光るマスは黒に囲まれていて、白にしても、ほかのモチと角でつながりません。黒です',
    trial: ({ value, dead }) => `光るマスを${value === WALL ? '白' : '黒'}にして先を読むと、${DEAD_ENDS[dead]}。${value === WALL ? '黒です' : '白（・）です'}`
};

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;

const mochikoro = {
    id: 'mochikoro',
    name: 'もちころ',
    rules: [
        '数字のないマスをいくつか黒く塗り、残った白いかたまり（モチ）を、すべて長方形（正方形もよい）にします。',
        '1つのモチに入る数字は、1つだけか、なしです。数字は、そのモチのマスの数です。数字のないモチは、どんな大きさでもかまいません。',
        'すべてのモチは、角（頂点）を通じてひとつながりにします。',
        '黒マスを 2×2 以上のかたまりにしてはいけません。黒マスどうしは、つながっていなくてもかまいません。'
    ],
    controls: '下の「塗る」「・」で付けるものを選び、マスを押すかなぞります。同じ印のマスを押すと消えます。白とわかったマスには「・」を付けておけます。',
    controlsShort: '下で「塗る」「・」を選び、なぞる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: `${sizeLabel('hard')}（先を読む所もある）` },
    // CPU が1手（ヒント1つ分：1つの理屈で決まるマス）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 5.5,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, grid } = countSolutions(puzzle, limit);
        return { count, solution: grid ? { cells: grid.map((v, i) => (puzzle.numbers[i] ? EMPTY : v === BLACK_CELL ? WALL : DOT)) } : null };
    },

    initialState: (puzzle) => ({ cells: new Array(puzzle.numbers.length).fill(EMPTY) }),

    // 入力の版（v）が違うもの（前の版の遊びかけの記録）は受け付けない（logic.js の INPUT_VERSION）
    applyInput(puzzle, state, input) {
        if (input?.v !== INPUT_VERSION) return state;
        if (!Array.isArray(input.cells) || !input.cells.length || ![EMPTY, WALL, DOT].includes(input.value)) return state;
        if (!input.cells.every(cell => Number.isInteger(cell) && cell >= 0 && cell < puzzle.numbers.length && (!puzzle.numbers[cell] || input.value === EMPTY))) return state;
        if (input.cells.every(cell => state.cells[cell] === input.value)) return state;
        const cells = state.cells.slice();
        input.cells.forEach(cell => { cells[cell] = input.value; });
        return { cells };
    },

    // 解けたか（塗ったマスを黒、ほかを白として、決まりをすべて満たす）と、まちがいの見えるマス
    // （2×2 の黒・数字が2つ入るモチ・大きすぎるモチ・長方形になれないモチ・閉じたのに数字より小さいモチ・ほかと角でつながらなくなったモチ）
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { width, height, numbers } = puzzle;
        const isBlack = (c) => !numbers[c] && state.cells[c] === WALL;
        const isWhite = (c) => Boolean(numbers[c]) || state.cells[c] === DOT;
        const errors = new Set();
        const mark = (cells) => cells.forEach(c => errors.add(c));
        for (const square of squaresOf(width, height)) if (square.every(isBlack)) mark(square);
        const nb = neighborsOf(width, height);
        for (const group of groupsOf(puzzle, isWhite)) {
            // モチは、少なくとも外接する長方形の大きさになる
            const box = cellsOfBounds(width, boundsOf(width, group.cells));
            const inside = box.filter(c => numbers[c]);
            const closed = group.cells.every(cell => nb[cell].every(next => isWhite(next) || isBlack(next)));
            const n = inside.length ? numbers[inside[0]] : 0;
            if (box.some(isBlack) || inside.length > 1 || (n && (box.length > n || (closed && box.length < n)))) mark(group.cells);
        }
        // 黒で切り離された白：いちばん大きいつながりのほかを示す
        const parts = cornerGroups(width, height, c => !isBlack(c)).map(part => part.filter(isWhite)).filter(part => part.length);
        const main = parts.reduce((best, part) => (part.length > best.length ? part : best), []);
        parts.forEach(part => { if (part !== main) mark(part); });
        const solved = isSolution(puzzle, state.cells.map((_, c) => (isBlack(c) ? BLACK_CELL : WHITE_CELL)));
        return { solved, errors: [...errors].sort((a, b) => a - b) };
    },

    // 次の一手：まちがった印があれば消す。なければ、理屈で決まるマスを示す（決まらなければ答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || mochikoro.check(puzzle, state).solved) return null;
        const answer = solutionGrid(puzzle);
        if (!answer) return null;
        const wrong = [];
        state.cells.forEach((v, cell) => {
            if (puzzle.numbers[cell] ? v !== EMPTY : (v === WALL && answer[cell] !== BLACK_CELL) || (v === DOT && answer[cell] !== WHITE_CELL)) wrong.push(cell);
        });
        if (wrong.length) return { input: { cells: wrong, value: EMPTY, v: INPUT_VERSION }, cells: wrong, message: 'まちがった印があります。消しましょう' };
        const step = deduce(puzzle, state.cells);
        // 答えと食い違う決まりは出さない（理屈は正しい推論なので、起きないはずの安全網）
        if (step && step.cells.every(c => (answer[c] === BLACK_CELL) === (step.value === WALL))) {
            const basis = step.basis.filter(c => !step.cells.includes(c)).map(i => ({ k: 'basis', i }));
            return { input: { cells: step.cells, value: step.value, v: INPUT_VERSION }, cells: [...step.cells, ...basis], message: MESSAGES[step.reason](step) };
        }
        const cell = state.cells.findIndex((v, i) => !puzzle.numbers[i] && v === EMPTY && answer[i] === BLACK_CELL);
        const target = cell >= 0 ? cell : state.cells.findIndex((v, i) => !puzzle.numbers[i] && v === EMPTY);
        if (target < 0) return null;
        const value = answer[target] === BLACK_CELL ? WALL : DOT;
        return { answerOnly: true, input: { cells: [target], value, v: INPUT_VERSION }, cells: [target], message: value === WALL ? 'このマスは黒です' : 'このマスは白（・）です' };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { cells: [randomInt(random, puzzle.numbers.length)], value: randomInt(random, 3), v: INPUT_VERSION };
    },

    render
};

export default mochikoro;
