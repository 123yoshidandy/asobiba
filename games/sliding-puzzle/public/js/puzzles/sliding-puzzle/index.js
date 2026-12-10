/**
 * スライドパズル（15パズル）
 * 問題・状態・入力の形は logic.js の先頭。数字のタイルを、空きマスにすべらせて、1 から順に並べればクリア
 * 難しさは、盤の大きさで決まる（やさしい 3×3（8パズル）/ ふつう 4×4（15パズル）/ むずかしい 5×5（24パズル））。必ず解ける並びだけを出す
 * 並べ方は何通りもあるので、solve の count は「解けるか」（1 か 0）。check は「並んだか」で判定する（まちがいというものはない）
 * 手数の自己ベスト（盤の大きさごと）は、records で puzzle-kit に渡す。結果の窓に、手数と自己ベストが出る
 * ヒントは、今の盤からの手順の、最初の1手（3×3 は最短。4×4 は最短かそれに近い手順。5×5 は段階解法で、最短ではない）
 */

import { generate, validPuzzle, tilesAfter, chainMoves, cellForDirection, neighbors, isGoal, pathFrom, solveTiles } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validMoves = (state) => Array.isArray(state?.moves) && state.moves.every(Number.isInteger);

// 今のタイルの並び（puzzle か state がおかしい・反則の手があれば null）
const tilesNow = (puzzle, state) => (validPuzzle(puzzle) && validMoves(state) ? tilesAfter(puzzle, state.moves) : null);

const HINT_MESSAGES = {
    optimal: (left) => `この数字を動かします。最短であと ${left} 手で並べられます`,
    near: (left) => `この数字を動かします。最短に近い手順で、あと ${left} 手で並べられます`,
    staged: (left) => `この数字を動かします。この手順を続けると、あと ${left} 手で並べられます`
};

const slidingPuzzle = {
    id: 'sliding-puzzle',
    name: 'スライドパズル',
    rules: [
        '数字を書いたタイルが並んだ盤に、空きマスが1つあります。空きマスのとなりのタイルを押すと、そのタイルが空きマスにすべり込みます。',
        '数字が左上から 1、2、3 … の順に並び、いちばん右下が空きマスになればクリアです。1手は、タイル1枚を1マス動かすことです。',
        '空きマスと同じ行か列にあるタイルを押すと、間のタイルもまとめて動かせます（手数は動いたタイルの枚数で数えます）。',
        '盤は、やさしい 3×3（8パズル）、ふつう 4×4（15パズル）、むずかしい 5×5（24パズル）の3種類です。どの問題も、かならず並べ終えられます。'
    ],
    controls: 'タイルを押す・スワイプする、または矢印キー（タイルが動く向き）で動かします。',
    difficulties: {
        easy: '3×3（8パズル）',
        normal: '4×4（15パズル）',
        hard: '5×5（24パズル）'
    },
    // CPU が1手（ヒント1つ分：タイル1枚を動かす）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 1.6,
    // 遊び方の図（examples.js）
    examples,

    // 追加の記録欄：手数の自己ベスト（盤の大きさごと。保存は sliding-puzzle.bestMoves。{ 大きさ: 手数 } で、昔から同じ形）
    records: {
        storageKey: 'bestMoves',
        key: (puzzle) => String(puzzle.size),
        metrics: [{ id: 'moves', label: '手数' }],
        measure: (puzzle, state) => [validMoves(state) ? state.moves.length : 0]
    },

    generate,

    // 並べ終える手順を答えにする（並べ方は何通りもあるので、count は 1 か 0）
    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const solved = solveTiles(puzzle.size, puzzle.tiles);
        return solved ? { count: 1, solution: { moves: solved.path } } : { count: 0, solution: null };
    },

    initialState: () => ({ moves: [] }),

    applyInput(puzzle, state, input) {
        const tiles = tilesNow(puzzle, state);
        if (!tiles || !input || typeof input !== 'object') return state;
        let moves = [];
        if (Number.isInteger(input.cell)) moves = chainMoves(puzzle.size, tiles, input.cell);
        else if (typeof input.dir === 'string') {
            const cell = cellForDirection(puzzle.size, tiles, input.dir);
            if (cell >= 0) moves = [cell];
        }
        return moves.length ? { moves: [...state.moves, ...moves] } : state;
    },

    // 並んだか。まちがいというものはないので、errors は常に空
    check(puzzle, state) {
        const tiles = tilesNow(puzzle, state);
        return { solved: Boolean(tiles) && isGoal(puzzle.size, tiles), errors: [] };
    },

    // 次の一手：今の盤からの手順の、最初の1手（動かすタイルが光る）
    hint(puzzle, state) {
        const tiles = tilesNow(puzzle, state);
        if (!tiles || isGoal(puzzle.size, tiles)) return null;
        const found = pathFrom(puzzle.size, tiles);
        if (!found || !found.path.length) return null;
        const cell = found.path[0];
        const left = found.path.length;
        return {
            input: { cell },
            cells: [cell],
            message: HINT_MESSAGES[found.quality](left)
        };
    },

    // 試験用：でたらめな1手（空きマスのとなりのタイルを1枚）
    randomInput(puzzle, state, random) {
        const tiles = tilesNow(puzzle, state);
        if (!tiles) return { cell: 0 };
        const around = neighbors(puzzle.size, tiles.indexOf(0));
        return { cell: around[randomInt(random, around.length)] };
    },

    render
};

export default slidingPuzzle;
