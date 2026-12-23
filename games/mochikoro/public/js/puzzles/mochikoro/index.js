/**
 * もちころ
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つで、ヒントは理屈（候補を減らす決まり）で決まるマスを示す
 * やさしいは 5×5、ふつうは 7×7、むずかしいは 9×9（壁のつながりを使う理屈が要る）
 */

import { generate, countSolutions, deduce, isSolution, neighborsOf, squaresOf, groupsOf, isRectangle, boundingArea, validPuzzle, EMPTY, WALL, DOT, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

// 答えの盤の値（logic.js と同じ）：0 白（島）・1 黒（壁）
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

const MESSAGES = {
    shape: {
        [WALL]: 'どの数字の長方形にも、ここは入れません（数字の大きさの長方形は、ほかの数字や壁の印をさけて置くしかありません）。壁です',
        [DOT]: 'この数字の長方形は、どの置き方でも、このマスを通ります。島（・）です'
    },
    near: {
        [WALL]: 'となりあう数字の島とぶつからない置き方だけを考えると、どの長方形にも入れないマスです。壁です',
        [DOT]: 'となりあう数字の島とぶつからない置き方は、このマスを通るものだけです。島（・）です'
    },
    square: {
        [WALL]: '壁が 2×2 にかたまらない置き方だけを考えると、どの長方形にも入れないマスです。壁です',
        [DOT]: '壁が 2×2 にかたまらないように、このマスは島（・）です'
    },
    link: {
        [WALL]: '壁はすべてつながります。つながらなくなる置き方を除くと、どの長方形にも入れないマスです。壁です',
        [DOT]: '壁がつながるように置くと、この数字の長方形は、このマスを通ります。島（・）です'
    },
    trial: {
        [WALL]: 'このマスを島にすると、どこかで行き詰まります。壁です',
        [DOT]: 'このマスを壁にすると、どこかで行き詰まります。島（・）です'
    }
};

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;

const mochikoro = {
    id: 'mochikoro',
    name: 'もちころ',
    rules: [
        'マスを塗って壁にし、残りのマスを島に分けましょう。島はすべて長方形（正方形もよい）で、数字を1つだけ含み、その数字は島のマスの数と同じです。数字のない島や、数字が2つある島は作れません。',
        '壁はすべてたて・よこにつながり、2×2 にかたまってはいけません。'
    ],
    controls: '下の「塗る」「・」で付けるものを選び、マスを押すかなぞります。同じ印のマスを押すと消えます。島とわかったマスには「・」を付けておけます。',
    controlsShort: '下で「塗る」「・」を選び、なぞる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: `${sizeLabel('hard')}（壁のつながりも使う）` },
    // CPU が1手（ヒント1つ分：1つの理屈で決まるマス）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 18,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, grid } = countSolutions(puzzle, limit);
        return { count, solution: grid ? { cells: grid.map((v, i) => (puzzle.numbers[i] ? EMPTY : v === BLACK_CELL ? WALL : DOT)) } : null };
    },

    initialState: (puzzle) => ({ cells: new Array(puzzle.numbers.length).fill(EMPTY) }),

    applyInput(puzzle, state, input) {
        if (!input || !Array.isArray(input.cells) || !input.cells.length || ![EMPTY, WALL, DOT].includes(input.value)) return state;
        if (!input.cells.every(cell => Number.isInteger(cell) && cell >= 0 && cell < puzzle.numbers.length && (!puzzle.numbers[cell] || input.value === EMPTY))) return state;
        if (input.cells.every(cell => state.cells[cell] === input.value)) return state;
        const cells = state.cells.slice();
        input.cells.forEach(cell => { cells[cell] = input.value; });
        return { cells };
    },

    // 解けたか（塗ったマスを壁、ほかを島として、決まりをすべて満たす）と、まちがいの見えるマス
    // （2×2 の壁・数字が2つの島・大きすぎる島・長方形になれない島・閉じたのに小さい島や数字のない島・閉じこめられた壁）
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { width, height, numbers } = puzzle;
        const marks = state.cells;
        const nb = neighborsOf(width, height);
        const isWhite = (c) => Boolean(numbers[c]) || marks[c] === DOT;
        const errors = new Set();
        for (const square of squaresOf(width, height)) {
            if (square.every(c => marks[c] === WALL && !numbers[c])) square.forEach(c => errors.add(c));
        }
        const hasOpen = (group) => group.cells.some(cell => nb[cell].some(next => marks[next] === EMPTY && !numbers[next]));
        for (const group of groupsOf(puzzle, isWhite)) {
            const size = group.numbers.length === 1 ? numbers[group.numbers[0]] : 0;
            const open = hasOpen(group);
            const wrong = group.numbers.length > 1
                || (size && (group.cells.length > size || boundingArea(width, group.cells) > size))
                || (!open && (!size || group.cells.length !== size || !isRectangle(width, group.cells)));
            if (wrong) group.cells.forEach(c => errors.add(c));
        }
        const walls = groupsOf(puzzle, c => marks[c] === WALL && !numbers[c]);
        if (walls.length > 1) walls.filter(group => !hasOpen(group)).forEach(group => group.cells.forEach(c => errors.add(c)));
        const solved = isSolution(puzzle, marks.map((v, i) => (!numbers[i] && v === WALL ? BLACK_CELL : WHITE_CELL)));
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
        if (wrong.length) return { input: { cells: wrong, value: EMPTY }, cells: wrong, message: 'まちがった印があります。消しましょう' };
        const step = deduce(puzzle, state.cells, { trial: true });
        if (step) {
            // 答えと食い違う決まりは出さない（理屈は正しい推論なので、起きないはずの安全網）
            const cells = step.cells.filter(c => (answer[c] === BLACK_CELL) === (step.value === WALL));
            if (cells.length) return { input: { cells, value: step.value }, cells, message: MESSAGES[step.rule][step.value] };
        }
        const cell = state.cells.findIndex((v, i) => !puzzle.numbers[i] && v === EMPTY && answer[i] === BLACK_CELL);
        const target = cell >= 0 ? cell : state.cells.findIndex((v, i) => !puzzle.numbers[i] && v === EMPTY);
        if (target < 0) return null;
        const value = answer[target] === BLACK_CELL ? WALL : DOT;
        return { answerOnly: true, input: { cells: [target], value }, cells: [target], message: value === WALL ? 'このマスは壁です' : 'このマスは島（・）です' };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { cells: [randomInt(random, puzzle.numbers.length)], value: randomInt(random, 3) };
    },

    render
};

export default mochikoro;
