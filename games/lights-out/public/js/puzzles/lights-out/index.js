/**
 * ライツアウト
 * 問題・状態・入力の形は logic.js の先頭。ライトを押すと、そのライトと上下左右が反転する。全部消せばクリア
 * 難しさは盤の大きさと、最少手数で決まる（やさしい 4×4・ふつう 5×5・むずかしい 6×6）。必ず解ける問題を、全部消えた盤から逆に押して作る
 * ヒントは、今の盤を全部消す最少の押し方（GF(2) の連立方程式）の1手を出す。まちがえた押し方をしたあとでも、そこから最少で解ける
 */

import { generate, lightsOf, minSolution, minMoves, isOff, levelsOf, cellCount, variantSeed, variantOfSeed } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validValues = (list, length, levels) => Array.isArray(list) && list.length === length && list.every(v => Number.isInteger(v) && v >= 0 && v < levels);
const validPuzzle = (puzzle) => Number.isInteger(puzzle?.size) && puzzle.size >= 2 && puzzle.size <= 8 && validValues(puzzle.lights, cellCount(puzzle), levelsOf(puzzle));
const validState = (puzzle, state) => validValues(state?.presses, cellCount(puzzle), levelsOf(puzzle)) && Number.isInteger(state.moves) && state.moves >= 0;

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
        '盤のライトをすべて消すパズルです。ライトを押すと、そのライトと上下左右のライトが反転します（点灯は消灯に、消灯は点灯になります）。',
        '押す回数が少ないほどよく、最少の手数も表示されます。',
        '解き方のコツ：上の段に点いているライトがあれば、その真下を押して消します。これを下の段へ順に繰り返すと、残るのは最下段だけになります。4×4 は、これで全部消えます。',
        '5×5 で最下段が残ったら、下の表のとおりに最上段を押してから、もう一度上から消します。表は左の列から順で、矢印の左の ● が残ったライト、右の ● が最上段で押すマスです。',
        ...LAST_ROW.map(([left, top]) => `${left} → ${top}`),
        '6×6 は、最上段の押し方を変えると、最下段の残り方が変わります。押した回数が奇数のライトには、右上に白い点が付きます（もう一度押すと消えます）。',
        '盤は「盤」で選べます。3段階：ライトは消灯・弱い・明るいの3段階で、押すたびに 消灯→弱い→明るい→消灯 と1段ずつ進みます。すべて消灯にすればクリアです。点は押した回数（3回で元に戻ります）です。六角：六角形のマスの盤で、押すと、そのライトと周りの6つが反転します。上の解き方のコツと表は、「ふつう」の盤のものです。'
    ],
    controls: 'ライトを押して、すべて消しましょう。',
    controlsShort: 'ライトを押して、すべて消す',
    retry: true,
    hintTarget: '次に押すライト',
    answerNote: 'どの問題も必ず解けます。最少の押し方は1つです。',
    difficulties: { easy: '小さい盤', normal: '中くらいの盤', hard: '大きい盤' },
    // CPU が1手（ヒント1つ分：1マス押す）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 10,
    variants: {
        label: '盤',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'three', label: '3段階' }, { id: 'hex', label: '六角' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    // 遊び方の図（examples.js）
    examples,

    // 追加の記録欄：手数と、最少より多い手数（最少手数は問題ごとに違うので、こちらが腕前の目安。0 が最高）。難しさ（盤の大きさ）ごと
    records: {
        storageKey: 'bestMoves',
        // ふつうの盤の鍵は今までどおり（大きさだけ）。ほかの盤は、混ざらないように頭を付ける
        key: (puzzle) => `${puzzle.shape === 'hex' ? 'hex' : levelsOf(puzzle) === 3 ? '3x' : ''}${puzzle.size}`,
        metrics: [{ id: 'moves', label: '手数' }, { id: 'over', label: '最少より多い手数' }],
        measure: (puzzle, state) => (validState(puzzle, state) ? [state.moves, Math.max(0, state.moves - minMoves(puzzle))] : null)
    },

    generate,

    // 最少の押し方を答えにする（4×4・5×5 は押し方が複数あるが、最少が1つの問題だけを作っている）
    solve(puzzle) {
        const best = minSolution(puzzle, puzzle.lights);
        if (!best) return { count: 0, solution: null };
        return { count: best.count, solution: { presses: best.presses, moves: best.weight } };
    },

    initialState: (puzzle) => ({ presses: new Array(cellCount(puzzle)).fill(0), moves: 0 }),

    applyInput(puzzle, state, input) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return state;
        const cell = input?.cell;
        if (!Number.isInteger(cell) || cell < 0 || cell >= cellCount(puzzle)) return state;
        const presses = state.presses.slice();
        presses[cell] = (presses[cell] + 1) % levelsOf(puzzle);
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
        const best = minSolution(puzzle, lights);
        const cell = best.presses.findIndex(v => v > 0);
        // 3段階と六角の盤は、上から下へ消すコツが当てはまらないので、手数だけを伝える
        if (puzzle.shape === 'hex' || levelsOf(puzzle) === 3) {
            const times = best.presses[cell] === 2 ? 'このライトは2回押します' : 'このライトを押します';
            return { input: { cell }, cells: [cell], message: `${times}（あと ${best.weight} 手）` };
        }
        return { input: { cell }, cells: [cell], message: cell < puzzle.size
            ? `最上段の押し方で、下の残り方が決まります（あと ${best.weight} 手）`
            : `真上のライトを消せるのは、もうここだけです（あと ${best.weight} 手）` };
    },

    // 試験用：でたらめな1手
    randomInput: (puzzle, state, random) => ({ cell: randomInt(random, cellCount(puzzle)) }),

    minMoves,
    render
};

export default lightsOut;
