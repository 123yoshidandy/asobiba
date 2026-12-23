/**
 * ライツアウト
 * 問題・状態・入力の形は logic.js の先頭。ライトを押すと、そのライトと上下左右が反転する。全部消せばクリア
 * 難しさは盤の大きさと、最少手数で決まる（やさしい 4×4・ふつう 5×5・むずかしい 6×6）。必ず解ける問題を、全部消えた盤から逆に押して作る
 * ヒントは、今の盤を全部消す最少の押し方（GF(2) の連立方程式）の1手を出す。まちがえた押し方をしたあとでも、そこから最少で解ける
 */

import { generate, lightsOf, minSolution, minMoves, isOff, SIZES } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validBits = (list, length) => Array.isArray(list) && list.length === length && list.every(v => v === 0 || v === 1);
const validPuzzle = (puzzle) => Number.isInteger(puzzle?.size) && puzzle.size >= 2 && puzzle.size <= 8 && validBits(puzzle.lights, puzzle.size ** 2);
const validState = (puzzle, state) => validBits(state?.presses, puzzle.size ** 2) && Number.isInteger(state.moves) && state.moves >= 0;

// 5×5 の表：[最下段の残り方, そのとき最上段で押すマス]（● が点灯・押すマス。解ける盤の残り方は、この7通りと「残らない」だけ）
export const LAST_ROW = [
    ['●●●○○', '○●○○○'],
    ['○○●●●', '○○○●○'],
    ['●○●●○', '○○○○●'],
    ['○●●○●', '●○○○○'],
    ['●●○●●', '○○●○○'],
    ['●○○○●', '●●○○○'],
    ['○●○●○', '●○○●○']
];

const lightsOut = {
    id: 'lights-out',
    name: 'ライツアウト',
    rules: [
        'ライトを押すと、そのライトと上下左右のライトが反転します（点灯は消灯に、消灯は点灯になります）。',
        '盤のライトをすべて消せばクリアです。押す回数が少ないほどよく、最少の手数も表示されます。',
        '解き方のコツ：上の段に点いているライトがあれば、その真下を押して消します。これを下の段へ順に繰り返すと、残るのは最下段だけになります。4×4 は、これで全部消えます。',
        '5×5 で最下段が残ったら、下の表のとおりに最上段を押してから、もう一度上から消します。表は左の列から順で、矢印の左の ● が残ったライト、右の ● が最上段で押すマスです。',
        ...LAST_ROW.map(([left, top]) => `${left} → ${top}`),
        '6×6 は、最上段の押し方を変えると、最下段の残り方が変わります。押した回数が奇数のライトには、右上に白い点が付きます（もう一度押すと消えます）。'
    ],
    controls: 'ライトを押して、すべて消しましょう。',
    controlsShort: 'ライトを押して、すべて消す',
    retry: true,
    hintTarget: '次に押すライト',
    answerNote: 'どの問題も必ず解けます。最少の押し方は1つです。',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：1マス押す）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 10,
    // 遊び方の図（examples.js）
    examples,

    // 追加の記録欄：手数と、最少より多い手数（最少手数は問題ごとに違うので、こちらが腕前の目安。0 が最高）。難しさ（盤の大きさ）ごと
    records: {
        storageKey: 'bestMoves',
        key: (puzzle) => String(puzzle.size),
        metrics: [{ id: 'moves', label: '手数' }, { id: 'over', label: '最少より多い手数' }],
        measure: (puzzle, state) => (validState(puzzle, state) ? [state.moves, Math.max(0, state.moves - minMoves(puzzle))] : null)
    },

    generate,

    // 最少の押し方を答えにする（4×4・5×5 は押し方が複数あるが、最少が1つの問題だけを作っている）
    solve(puzzle) {
        const best = minSolution(puzzle.size, puzzle.lights);
        if (!best) return { count: 0, solution: null };
        return { count: best.count, solution: { presses: best.presses, moves: best.weight } };
    },

    initialState: (puzzle) => ({ presses: new Array(puzzle.size ** 2).fill(0), moves: 0 }),

    applyInput(puzzle, state, input) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return state;
        const cell = input?.cell;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.size ** 2) return state;
        const presses = state.presses.slice();
        presses[cell] ^= 1;
        return { presses, moves: state.moves + 1 };
    },

    // 解けたか（すべて消えたか）。まちがいというものはないので、errors は常に空
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        return { solved: isOff(lightsOf(puzzle, state.presses)), errors: [] };
    },

    // 次の一手：今の盤を全部消す最少の押し方の、先頭の1マス（左上から順）。理由は、遊び方の「上から消す」コツに合わせて伝える
    // 2段目より下が先頭なら、それより上の段には押すマスがないので、真上のライトは点いていて、消せるのはそのマスだけ
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return null;
        const lights = lightsOf(puzzle, state.presses);
        if (isOff(lights)) return null;
        const best = minSolution(puzzle.size, lights);
        const cell = best.presses.indexOf(1);
        return { input: { cell }, cells: [cell], message: cell < puzzle.size
            ? `最上段の押し方で、下の残り方が決まります（あと ${best.weight} 手）`
            : `真上のライトを消せるのは、もうここだけです（あと ${best.weight} 手）` };
    },

    // 試験用：でたらめな1手
    randomInput: (puzzle, state, random) => ({ cell: randomInt(random, puzzle.size ** 2) }),

    minMoves,
    render
};

export default lightsOut;
