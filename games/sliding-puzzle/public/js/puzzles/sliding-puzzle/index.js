/**
 * スライドパズル（15パズル）
 * 問題・状態・入力の形は logic.js の先頭。数字のタイルを、空きマスにすべらせて、1 から順に並べればクリア
 * 難しさは、盤の大きさで決まる（やさしい 3×3（8パズル）/ ふつう 4×4（15パズル）/ むずかしい 5×5（24パズル））。必ず解ける並びだけを出す
 * 並べ方は何通りもあるので、solve の count は「解けるか」（1 か 0）。check は「並んだか」で判定する（まちがいというものはない）
 * 手数の自己ベスト（盤の大きさごと）は、records で puzzle-kit に渡す。結果の窓に、手数と自己ベストが出る
 * ヒントは、今の盤からの手順の、最初の1手（3×3 は最短。4×4 は最短かそれに近い手順。5×5 は段階解法で、最短ではない）
 */

import { generate, validPuzzle, tilesAfter, chainMoves, neighbors, isGoal, pathFrom, solveTiles, PICTURE_SEED, RING_SEED } from './logic.js';
import { ringAfter, isRingGoal, isCode, decode, codeOf, lineCells, ringPath, ringPathFrom, validRing } from './ring.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validMoves = (state) => Array.isArray(state?.moves) && state.moves.every(Number.isInteger);

// 今のタイルの並び（puzzle か state がおかしい・反則の手があれば null）
const tilesNow = (puzzle, state) => {
    if (puzzle?.ring) return validMoves(state) ? ringAfter(puzzle, state.moves) : null;
    return validPuzzle(puzzle) && validMoves(state) ? tilesAfter(puzzle, state.moves) : null;
};

const solvedTiles = (puzzle, tiles) => (puzzle.ring ? isRingGoal(tiles) : isGoal(puzzle.size, tiles));

function ringHint(puzzle, tiles) {
    const path = ringPathFrom(puzzle.size, tiles);
    if (!path?.length) return null;
    const { axis, line, dir } = decode(puzzle.size, path[0]);
    const name = axis ? `左から${line + 1}列目を${dir > 0 ? '下' : '上'}` : `上から${line + 1}段目を${dir > 0 ? '右' : '左'}`;
    return {
        input: { shift: path[0], times: 1 },
        cells: lineCells(puzzle.size, axis, line),
        message: `${name}へ1つずらします。この手順を続けると、あと ${path.length} 手で並べられます`
    };
}

const HINT_MESSAGES = {
    optimal: (name, left) => `この${name}を動かします。最短であと ${left} 手で並べられます`,
    near: (name, left) => `この${name}を動かします。最短に近い手順で、あと ${left} 手で並べられます`,
    staged: (name, left) => `この${name}を動かします。この手順を続けると、あと ${left} 手で並べられます`
};

const slidingPuzzle = {
    id: 'sliding-puzzle',
    name: 'スライドパズル',
    // 盤の種類。「絵」は、シードを PICTURE_SEED 以上にする
    variants: {
        label: '盤の種類',
        options: [{ id: 'number', label: '数字' }, { id: 'picture', label: '絵' }, { id: 'ring', label: '輪ずらし' }],
        seed: (id, seed) => (id === 'picture' ? PICTURE_SEED + seed : id === 'ring' ? RING_SEED + seed : seed),
        of: (seed) => (seed >= RING_SEED ? 'ring' : seed >= PICTURE_SEED ? 'picture' : 'number')
    },
    rules: [
        'タイルをすべらせて、数字を順に並べるパズルです。盤には空きマスが1つあります。空きマスのとなりのタイルを押すと、そのタイルが空きマスにすべり込みます。',
        '数字が左上から 1、2、3 … の順に並び、いちばん右下が空きマスになればクリアです。1手は、タイル1枚を1マス動かすことです。',
        '空きマスと同じ行か列にあるタイルを押すと、間のタイルもまとめて動かせます（手数は動いたタイルの枚数で数えます）。',
        '盤は、やさしい 3×3（8パズル）、ふつう 4×4（15パズル）、むずかしい 5×5（24パズル）の3種類です。どの問題も、かならず並べ終えられます。',
        '「盤の種類」で「絵」を選ぶと、数字の代わりに、ばらばらになった絵をそろえます。盤の下に見本が出ます。「番号」のボタンで、タイルに小さく番号を出すかを選べます。',
        '「輪ずらし」は空きマスがありません。行や列を指でなぞると1列全部が動き、端の札は反対側に出ます（1マスで1手。数字だけで、絵とは選べません）。1 から順に並べればクリアです。ヒントの手順は最短ではありません。'
    ],
    controls: 'タイルを押すか、スワイプして動かします。',
    controlsShort: 'タイルを押すか、スワイプで動かす',
    retry: true,
    answerNote: 'どの問題も必ず解けます。解き方は、何通りもあることがあります。',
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
        // 絵の手数は、数字の手数と分ける
        key: (puzzle) => (puzzle.ring ? `${puzzle.size}@ring` : puzzle.art === undefined ? String(puzzle.size) : `${puzzle.size}@picture`),
        metrics: [{ id: 'moves', label: '手数' }],
        measure: (puzzle, state) => [validMoves(state) ? state.moves.length : 0]
    },

    generate,

    // 並べ終える手順を答えにする（並べ方は何通りもあるので、count は 1 か 0）
    solve(puzzle) {
        if (puzzle?.ring) {
            const path = validRing(puzzle) ? ringPath(puzzle.size, puzzle.tiles) : null;
            return path ? { count: 1, solution: { moves: path } } : { count: 0, solution: null };
        }
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const solved = solveTiles(puzzle.size, puzzle.tiles);
        return solved ? { count: 1, solution: { moves: solved.path } } : { count: 0, solution: null };
    },

    initialState: () => ({ moves: [] }),

    applyInput(puzzle, state, input) {
        const tiles = tilesNow(puzzle, state);
        if (!tiles || !input || typeof input !== 'object') return state;
        let moves = [];
        if (puzzle.ring) {
            // 輪ずらし：{ shift: code, times }（times はずらすマス数）
            if (isCode(puzzle.size, input.shift) && Number.isInteger(input.times) && input.times > 0 && input.times < puzzle.size) moves = new Array(input.times).fill(input.shift);
        } else if (Number.isInteger(input.cell)) moves = chainMoves(puzzle.size, tiles, input.cell);
        return moves.length ? { moves: [...state.moves, ...moves] } : state;
    },

    // 並んだか。まちがいというものはないので、errors は常に空
    check(puzzle, state) {
        const tiles = tilesNow(puzzle, state);
        return { solved: Boolean(tiles) && solvedTiles(puzzle, tiles), errors: [] };
    },

    // 次の一手：今の盤からの手順の、最初の1手（動かすタイルが光る）
    hint(puzzle, state) {
        const tiles = tilesNow(puzzle, state);
        if (!tiles || solvedTiles(puzzle, tiles)) return null;
        if (puzzle.ring) return ringHint(puzzle, tiles);
        const found = pathFrom(puzzle.size, tiles);
        if (!found || !found.path.length) return null;
        const cell = found.path[0];
        const left = found.path.length;
        return {
            input: { cell },
            cells: [cell],
            message: HINT_MESSAGES[found.quality](puzzle.art === undefined ? '数字' : 'タイル', left)
        };
    },

    // 試験用：でたらめな1手（空きマスのとなりのタイルを1枚）
    randomInput(puzzle, state, random) {
        const tiles = tilesNow(puzzle, state);
        if (!tiles) return { cell: 0 };
        if (puzzle.ring) return { shift: codeOf(puzzle.size, randomInt(random, 2), randomInt(random, puzzle.size), randomInt(random, 2) ? 1 : -1), times: 1 };
        const around = neighbors(puzzle.size, tiles.indexOf(0));
        return { cell: around[randomInt(random, around.length)] };
    },

    render
};

export default slidingPuzzle;
