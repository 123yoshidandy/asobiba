/**
 * ダブルチョコ
 * 問題・状態・入力の形は logic.js の先頭。解が1つの問題だけを出す
 * ヒントは、答えにない線を消す手を先に出し、次に、線が足りない領域（数字のあるもの・線がすでに多いものを先に）のふちを示す
 */

import {
    generate, countSolutions, groupsOf, edgesOfGroups, edgeCount, edgeCells, isEdgeList, regionsOf, regionOk, regionHopeless,
    validPuzzle, SIZES
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const solutionCache = new Map();
function answerOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        const groups = groupsOf(countSolutions(puzzle, 1).solutions[0]);
        solutionCache.set(key, { groups, edges: new Set(edgesOfGroups(puzzle, groups)) });
    }
    return solutionCache.get(key);
}

const validState = (puzzle, state) => Boolean(state) && isEdgeList(puzzle, state.edges) && new Set(state.edges).size === state.edges.length;
const sortNumbers = (list) => list.slice().sort((a, b) => a - b);

const doubleChoco = {
    id: 'double-choco',
    name: 'ダブルチョコ',
    rules: [
        '盤面は、白いマスと灰色のマスに塗り分けられています。マスの間の線をなぞって、盤面をいくつかの領域に分けましょう。領域は、長方形でなくてかまいません（つながったマスなら、どんな形でも）。',
        'どの領域にも、白いマスと灰色のマスが同じ数だけ入ります。',
        'マスの中の数字は、そのマスがある領域の、白いマスの数（灰色のマスの数と同じ）です。数字のない領域もあります。',
        'すべてのマスを領域に分け、どの領域も決まりを満たすと完成です。'
    ],
    controls: 'マスの間の線に沿って、点から点へ指をすべらせると線を引きます。線を押すと、その線を消します。',
    controlsShort: '点から点へなぞって線を引く',
    difficulties: Object.fromEntries(Object.entries(SIZES).map(([id, [w, h]]) => [id, `${w}×${h}`])),
    // CPU が1手（ヒント1つ分：領域1つのふち）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 6,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solutions } = countSolutions(puzzle, limit);
        return { count, solution: solutions.length ? { edges: edgesOfGroups(puzzle, groupsOf(solutions[0])) } : null };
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

    // 解けたか（どの領域も、白と灰色が同数で、数字と合い、よけいな線もない）と、まちがっているマス
    // まちがいに数えるのは、これ以上線を足しても直らない、盤面の半分以下の領域：白と灰色の数がちがう・白の数より大きい数字がある
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { regions, owner } = regionsOf(puzzle, state.edges);
        const bad = new Set();
        let allOk = true;
        for (const region of regions) {
            if (!regionOk(puzzle, region)) allOk = false;
            // 小さい領域だけを示す（ある領域の白と灰色が合わないと、残りの大きな領域も合わなくなるが、そちらは原因ではない）
            if (regionHopeless(puzzle, region) && region.cells.length * 2 <= puzzle.width * puzzle.height) region.cells.forEach(x => bad.add(x));
        }
        // 領域がすべてよくても、領域の中にあるよけいな線が残っていれば、その両側のマスを示す
        if (allOk) {
            state.edges.forEach(edge => {
                const [a, b] = edgeCells(puzzle, edge);
                if (owner[a] === owner[b]) { bad.add(a); bad.add(b); }
            });
        }
        return { solved: allOk && !bad.size, errors: sortNumbers([...bad]) };
    },

    // 次の一手：答えにない線があれば消す。なければ、ふちの線が足りない領域を1つ選んで、そのふちを引く
    hint(puzzle, state) {
        if (!validState(puzzle, state) || doubleChoco.check(puzzle, state).solved) return null;
        const answer = answerOf(puzzle);
        const wrong = state.edges.find(edge => !answer.edges.has(edge));
        if (wrong !== undefined) {
            return { input: { edges: [wrong], value: 0 }, cells: edgeCells(puzzle, wrong), message: 'この線はちがいます。消します' };
        }
        const drawn = new Set(state.edges);
        const clueCells = new Set(puzzle.clues.map(([cell]) => cell));
        const open = answer.groups.map(cells => {
            const inside = new Set(cells);
            const missing = [];
            for (let e = 0; e < edgeCount(puzzle); e++) {
                const [a, b] = edgeCells(puzzle, e);
                if (inside.has(a) !== inside.has(b) && !drawn.has(e)) missing.push(e);
            }
            return { cells, missing, clued: cells.some(cell => clueCells.has(cell)) };
        }).filter(x => x.missing.length);
        if (!open.length) return null;
        // 数字のある領域を先に。次に、足りない線が少ないもの
        open.sort((x, y) => Number(y.clued) - Number(x.clued) || x.missing.length - y.missing.length || x.cells[0] - y.cells[0]);
        const { cells, missing } = open[0];
        const n = cells.length / 2;
        return { answerOnly: true, input: { edges: missing, value: 1 }, cells, message: `白と灰色が${n}マスずつの領域は、こうなります` };
    },

    // 試験用：でたらめな1手（1〜3本の線を引くか、消す）
    randomInput(puzzle, state, random) {
        const total = edgeCount(puzzle);
        const edges = Array.from({ length: 1 + randomInt(random, 3) }, () => randomInt(random, total));
        return { edges: [...new Set(edges)], value: random() < 0.75 ? 1 : 0 };
    },

    render
};

export default doubleChoco;
