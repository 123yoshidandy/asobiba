/**
 * タタミバリ
 * 問題・状態・入力の形は logic.js の先頭。解が1つの問題だけを作る
 * ヒントは、答えにない線を消す手を先に出し、次に置き方がいちばん少ない記号の長方形のふちを示す
 */

import {
    generate, countSolutions, candidatesOf, regionsOf, regionOk, crossesOf, edgeCount, edgeCells, edgesOfRects, rectEdges,
    isEdgeList, cellsOf, innerEdges, SIZES, SQUARE, TALL, WIDE
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const solutionCache = new Map();
function answerOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        const rects = countSolutions(puzzle, 1).solutions[0];
        solutionCache.set(key, { rects, edges: new Set(edgesOfRects(puzzle, rects)) });
    }
    return solutionCache.get(key);
}

const validState = (puzzle, state) => Boolean(state) && isEdgeList(puzzle, state.edges) && new Set(state.edges).size === state.edges.length;
const sortNumbers = (list) => list.slice().sort((a, b) => a - b);

const SYMBOL_NAMES = { [SQUARE]: '■（正方形）', [TALL]: '｜（縦長）', [WIDE]: '―（横長）' };

const tatamibari = {
    id: 'tatamibari',
    name: 'タタミバリ',
    rules: [
        '盤面を、マスの間の線をなぞって、長方形（正方形も）に分けましょう。',
        'どの長方形にも、記号がちょうど1つ入ります。■ のある長方形は正方形、｜ は縦長（たてがよこより長い）、― は横長（よこがたてより長い）にします。すべてのマスを分けると完成です。',
        '4つの長方形が1つの点に集まる（線が十字になる）分け方はできません。'
    ],
    controls: 'マスの間の線に沿って、点から点へ指をすべらせると線を引きます。線を押すと、その線を消します。',
    controlsShort: '点から点へなぞって線を引く',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：長方形1つのふち）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 7,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solutions } = countSolutions(puzzle, limit);
        return { count, solution: solutions.length ? { edges: edgesOfRects(puzzle, solutions[0]) } : null };
    },

    initialState: () => ({ edges: [] }),

    applyInput(puzzle, state, input) {
        if (!input || !validState(puzzle, state)) return state;
        if (!isEdgeList(puzzle, input.edges) || !input.edges.length) return state;
        const set = new Set(state.edges);
        for (const edge of input.edges) {
            if (input.value === 1) set.add(edge);
            else if (input.value === 0) set.delete(edge);
            else return state;
        }
        const edges = sortNumbers([...set]);
        return edges.length === state.edges.length && edges.every((x, i) => x === state.edges[i]) ? state : { edges };
    },

    // 解けたか（どの領域も、記号1つの長方形で、形が合い、十字もよけいな線もない）と、まちがっているマス
    // まちがいに数えるのは、これ以上線を足しても直らないもの：記号のない領域・記号1つなのに形がちがう領域・十字
    check(puzzle, state) {
        if (!validState(puzzle, state)) return { solved: false, errors: [] };
        const { regions, owner } = regionsOf(puzzle, state.edges);
        const bad = new Set();
        let allOk = true;
        for (const region of regions) {
            if (!regionOk(puzzle, region)) allOk = false;
            if (region.clues.length === 0 || (region.clues.length === 1 && !regionOk(puzzle, region))) region.cells.forEach(x => bad.add(x));
        }
        const crosses = crossesOf(puzzle, state.edges);
        const { width: w } = puzzle;
        for (const [x, y] of crosses) [(y - 1) * w + x - 1, (y - 1) * w + x, y * w + x - 1, y * w + x].forEach(cell => bad.add(cell));
        // 領域がすべてよくても、領域の中にあるよけいな線が残っていれば、その両側のマスを示す
        if (allOk && !crosses.length) {
            state.edges.forEach(edge => {
                const [a, b] = edgeCells(puzzle, edge);
                if (owner[a] === owner[b]) { bad.add(a); bad.add(b); }
            });
        }
        return { solved: allOk && !bad.size, errors: sortNumbers([...bad]) };
    },

    // 次の一手：答えにない線があれば消す。なければ、置き方がいちばん少ない記号の長方形のふちを引く
    hint(puzzle, state) {
        if (!validState(puzzle, state) || tatamibari.check(puzzle, state).solved) return null;
        const answer = answerOf(puzzle);
        const wrong = state.edges.find(edge => !answer.edges.has(edge));
        if (wrong !== undefined) {
            return { input: { edges: [wrong], value: 0 }, cells: edgeCells(puzzle, wrong), message: 'この線はちがいます。消します' };
        }
        const drawn = new Set(state.edges);
        const candidates = candidatesOf(puzzle);
        // ふちの線が足りない、答えの長方形
        const open = answer.rects.map(rect => ({ rect, missing: rectEdges(puzzle, rect).filter(edge => !drawn.has(edge)) })).filter(x => x.missing.length);
        if (!open.length) return null;
        const choices = open.map(({ rect, missing }) => {
            const clue = puzzle.clues.findIndex(([cell]) => cellsOf(rect, puzzle.width).includes(cell));
            // その記号の置き方のうち、中に引いた線を含まないもの
            const n = candidates.byClue[clue].filter(candidate => !innerEdges(puzzle, candidate.rect).some(edge => drawn.has(edge))).length;
            return { rect, missing, clue, n };
        });
        choices.sort((x, y) => x.n - y.n || x.missing.length - y.missing.length || x.clue - y.clue);
        const { rect, missing, clue, n } = choices[0];
        const name = SYMBOL_NAMES[puzzle.clues[clue][1]];
        const message = n === 1
            ? `${name} の長方形は、ほかの記号をよけると、この形しか置けません`
            : `${name} の長方形は、こうなります`;
        return { input: { edges: missing, value: 1 }, cells: cellsOf(rect, puzzle.width), message };
    },

    // 試験用：でたらめな1手（1〜3本の線を引くか、消す）
    randomInput(puzzle, state, random) {
        const total = edgeCount(puzzle);
        const edges = Array.from({ length: 1 + randomInt(random, 3) }, () => randomInt(random, total));
        return { edges: [...new Set(edges)], value: random() < 0.75 ? 1 : 0 };
    },

    render
};

export default tatamibari;
