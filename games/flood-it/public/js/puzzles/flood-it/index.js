/**
 * フラッドイット
 * 問題・状態・入力の形は logic.js の先頭。左上のマスとつながった同じ色の領域を、パレットの色に塗り替えて広げ、決められた手数以内に盤全体を1色にすればクリア
 * 難しさは、盤の大きさと色の数で決まる（やさしい 8×8・4色 / ふつう 12×12・5色 / むずかしい 14×14・6色）。手数の上限は、目標の手数（par）に余裕を足したもの
 * 解は何通りもあるので、solve の count は「上限以内に塗れるか」（1 か 0）。check は「上限以内に盤全体が1色になったか」で判定する
 * ヒントは、貪欲に1手先を見て選んだ次の色（手数が足りなくなった盤からは、「待った」を勧める）
 */

import { PLAN, colorName, generate, validPuzzle, boardAfter, isComplete, options, planFrom, startBoard, movesLeft, nextColor } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validMoves = (state) => Array.isArray(state?.moves) && state.moves.every(Number.isInteger);

// 今の盤（puzzle か state がおかしい・色がおかしければ null）
const boardNow = (puzzle, state) => (validPuzzle(puzzle) && validMoves(state) ? boardAfter(puzzle, state.moves) : null);

const sizeText = (difficulty) => `${PLAN[difficulty].size}×${PLAN[difficulty].size}・${PLAN[difficulty].colors}色`;

const floodIt = {
    id: 'flood-it',
    name: 'フラッドイット',
    rules: [
        '色とりどりのマスが並んだ盤があります。左上のマスと、同じ色でつながったマスのかたまりが「あなたの領域」です。',
        '下のパレットから色を選ぶと、領域がその色に塗り替わります。隣り合うその色のマスが領域に飲み込まれて、領域が広がります。',
        '決められた手数以内に、盤全体を1色にすればクリアです。手数は、問題ごとに「手順の目安＋余裕」で決まっています。手数を使い切ると、それ以上は塗れません（「待った」か「最初から」で戻れます）。',
        '余った手数が多いほど ★ が増えます（目安の手数以内なら ★3つ）。盤は、やさしい 8×8（4色）、ふつう 12×12（5色）、むずかしい 14×14（6色）です。'
    ],
    controls: 'パレットの色を押して塗ります。',
    controlsShort: '下の色を押して塗る',
    retry: true,
    answerNote: 'どの問題も必ず解けます。解き方は、何通りもあることがあります。',
    difficulties: Object.fromEntries(Object.keys(PLAN).map(id => [id, sizeText(id)])),
    // CPU が1手（ヒント1つ分：1回塗る）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 6,
    // 遊び方の図（examples.js）
    examples,

    // 追加の記録欄：手数の自己ベスト（盤の大きさごと）
    records: {
        storageKey: 'bestMoves',
        key: (puzzle) => `${puzzle.size}:${puzzle.colors}`,
        metrics: [{ id: 'moves', label: '手数' }],
        measure: (puzzle, state) => [validMoves(state) ? state.moves.length : 0]
    },

    generate,

    // 目安の手順を答えにする（塗り方は何通りもあるので、count は 1 か 0）
    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const moves = planFrom(startBoard(puzzle), puzzle.colors);
        return moves.length <= puzzle.limit ? { count: 1, solution: { moves } } : { count: 0, solution: null };
    },

    initialState: () => ({ moves: [] }),

    applyInput(puzzle, state, input) {
        const board = boardNow(puzzle, state);
        if (!board || !input || typeof input !== 'object') return state;
        if (input.undo === true) return state.moves.length ? { moves: state.moves.slice(0, -1) } : state;
        const { color } = input;
        // 解けたあと・手数を使い切ったあとは塗れない。何も飲み込まない色も塗れない
        if (isComplete(board) || state.moves.length >= puzzle.limit) return state;
        if (!Number.isInteger(color) || !options(board, puzzle.colors).some(o => o.color === color)) return state;
        return { moves: [...state.moves, color] };
    },

    // 上限以内に、盤全体が1色になったか。まちがいというものはないので、errors は常に空
    check(puzzle, state) {
        const board = boardNow(puzzle, state);
        return { solved: Boolean(board) && isComplete(board) && state.moves.length <= puzzle.limit, errors: [] };
    },

    // 次の一手：今の盤から、手順の最初の色（その色のパレットが光る）。上限に届かなくなった盤からは、1手戻す
    hint(puzzle, state) {
        const board = boardNow(puzzle, state);
        if (!board || isComplete(board)) return null;
        const left = movesLeft(puzzle, state.moves);
        if (state.moves.length + left > puzzle.limit) {
            return { input: { undo: true }, cells: [], message: 'この先は、手数が足りなくなりそうです。「待った」で戻って、塗り直しましょう' };
        }
        const color = nextColor(board, puzzle.colors);
        if (color === null) return null;
        return {
            input: { color },
            cells: [color],
            message: `${colorName(color)}（${color + 1}）に塗ります。あと ${left} 手で1色になります（上限まで ${puzzle.limit - state.moves.length} 手）`
        };
    },

    // 試験用：でたらめな1手（領域の隣にある色を1つ）
    randomInput(puzzle, state, random) {
        const board = boardNow(puzzle, state);
        const choices = board ? options(board, puzzle.colors) : [];
        if (!choices.length) return { color: 0 };
        return { color: choices[randomInt(random, choices.length)].color };
    },

    render
};

export default floodIt;
