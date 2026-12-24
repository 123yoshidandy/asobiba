/**
 * ペグソリティア
 * 問題・状態・入力の形は logic.js の先頭。駒を縦か横に飛び越して取り、最後の1個にすればクリア
 * 難しさは、盤と駒の数で決まる（やさしい 英国式・8個 / ふつう 英国式・32個 / むずかしい フランス式・36個）
 * 盤の種類「印の穴」では puzzle.goal があり、最後の1個をその穴に残すとクリア
 * 解は何通りもあるので、solve の count は「1個にできるか」（1 か 0）。check は「1個になったか」で判定する
 * ヒントは、今の盤から1個にできる手順を探して、その最初の1手を出す。行き止まりの盤（もう1個にできない）では、戻すよう伝える
 */

import { generate, validPuzzle, pegsAfter, pegsOf, countPegs, legalMoves, canJump, solveFrom, variantSeed, variantOfSeed } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validMove = (move) => Array.isArray(move) && move.length === 2 && move.every(Number.isInteger);
const validState = (state) => Array.isArray(state?.moves) && state.moves.every(validMove);

// 今の駒の位置（puzzle か state がおかしい・反則の手があれば null）
const pegsNow = (puzzle, state) => (validPuzzle(puzzle) && validState(state) ? pegsAfter(puzzle, state.moves) : null);

const pegSolitaire = {
    id: 'peg-solitaire',
    name: 'ペグソリティア',
    rules: [
        '駒を飛び越して取りながら、残り1個まで減らすパズルです。駒は、縦か横にとなりの駒を1つ飛び越して、その先の空いている穴に入ります。飛び越された駒は、盤から取り除かれます（斜めには飛べません）。',
        '飛べる手がなくなるまで続け、駒が最後の1個になればクリアです。2個以上残って動けなくなったら、「待った」や「最初から」でやり直します。',
        '盤いっぱいに駒を並べた問題（ふつう・むずかしい）で、最後の1個がはじめの空き穴に入ると「ぴったり」です。',
        '盤は、十字形の33穴（英国式）と、角を丸めた37穴（フランス式）の2種類です。',
        '「盤」でも遊び方を選べます。斜め：同じ盤で、斜めにも飛べます。形：ちがう形の盤です（やさしいは三角の15穴、ふつうは三角の21穴、むずかしいは6×6の四角）。三角の盤では、辺にそった6つの向きに飛べます。どれも1個にできます。印の穴：最後の1個を、印（点線の輪と星）の付いた穴に残すとクリアです。ほかの穴に1個残っても、クリアになりません。'
    ],
    controls: '駒を押して、飛び越す先の穴を押します（駒をなぞって動かしてもよい）。',
    controlsShort: '駒を押して、飛び越す先の穴を押す',
    answerNote: 'どの問題も必ず解けます。解き方は、何通りもあることがあります。',
    difficulties: { easy: '入門', normal: '駒いっぱい', hard: '大きい盤' },
    // CPU が1手（ヒント1つ分：1回飛ぶ）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 4,
    variants: {
        label: '盤',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'diagonal', label: '斜め' }, { id: 'shape', label: '形' }, { id: 'goal', label: '印の穴' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    // 遊び方の図（examples.js）
    examples,

    generate,

    // 1個にする手順を答えにする（解は何通りもあるので、count は 1 か 0）
    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const result = solveFrom(puzzle.board, pegsOf(puzzle), { goal: puzzle.goal });
        if (result.status !== 'solved') return { count: 0, solution: null };
        return { count: 1, solution: { moves: result.path } };
    },

    initialState: () => ({ moves: [] }),

    applyInput(puzzle, state, input) {
        const pegs = pegsNow(puzzle, state);
        if (!pegs || !input || typeof input !== 'object') return state;
        // 直前の手を取り消す（ヒントが、行き止まりから戻すのに使う）
        if (input.back === true) return state.moves.length ? { moves: state.moves.slice(0, -1) } : state;
        const { from, to } = input;
        if (!Number.isInteger(from) || !Number.isInteger(to) || !canJump(puzzle.board, pegs, from, to)) return state;
        return { moves: [...state.moves, [from, to]] };
    },

    // 解けたか（駒が1個だけ残ったか）。まちがいというものはないので、errors は常に空
    check(puzzle, state) {
        const pegs = pegsNow(puzzle, state);
        return { solved: Boolean(pegs) && countPegs(pegs) === 1 && (puzzle.goal === undefined || pegs[puzzle.goal] === 1), errors: [] };
    },

    // 次の一手：今の盤から1個にできる手順の、最初の1手。1個にできない盤では、1手戻す
    hint(puzzle, state) {
        const pegs = pegsNow(puzzle, state);
        if (!pegs || this.check(puzzle, state).solved) return null;
        const marked = puzzle.goal !== undefined;
        const result = solveFrom(puzzle.board, pegs, { goal: puzzle.goal });
        if (result.status === 'solved') {
            const [from, to] = result.path[0];
            return {
                input: { from, to },
                cells: [from, to],
                message: `ここを飛び越します。あと ${result.path.length} 手で、${marked ? '印の穴に1個残せます' : '1個にできます'}`
            };
        }
        const last = state.moves.at(-1);
        if (!last) return null;
        const aim = marked ? '印の穴に残す' : '1個にする';
        const reason = result.status === 'dead' ? (marked ? 'ここからは、印の穴に残せません' : 'ここからは、1個にできません') : `ここから${aim}道は、見つかりません`;
        return { input: { back: true }, cells: [last[0], last[1]], message: `${reason}。「待った」で戻りましょう` };
    },

    // 試験用：でたらめな1手（飛べる手がなければ、1手戻す）
    randomInput(puzzle, state, random) {
        const pegs = pegsNow(puzzle, state);
        const moves = pegs ? legalMoves(puzzle.board, pegs) : [];
        if (moves.length) {
            const { from, to } = moves[randomInt(random, moves.length)];
            return { from, to };
        }
        return { back: true };
    },

    render
};

export default pegSolitaire;
