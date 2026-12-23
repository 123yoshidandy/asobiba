/**
 * ギャラクシー（天体ショー）
 * 問題・状態・入力の形は logic.js の先頭。解が1つの問題だけを作る
 * ヒントは、答えにない線を消す手を先に出し、次に、できかけがいちばん進んでいる星の領域のふちを示す
 */

import {
    generate, countSolutions, analyze, regionOk, edgesOfOwners, edgeCount, edgeCells, dotCells, isEdgeList, isDot,
    SIZES, MAX_DOT_COUNT
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const solutionCache = new Map();
function answerOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        const owners = countSolutions(puzzle, 1).owners[0];
        solutionCache.set(key, { owners, edges: new Set(edgesOfOwners(puzzle, owners)) });
    }
    return solutionCache.get(key);
}

const validPuzzle = (puzzle) => Boolean(puzzle) && Array.isArray(puzzle.dots) && puzzle.dots.length <= MAX_DOT_COUNT && puzzle.dots.every(dot => isDot(puzzle, dot));
const validState = (puzzle, state) => Boolean(state) && isEdgeList(puzzle, state.edges) && new Set(state.edges).size === state.edges.length;
const sortNumbers = (list) => list.slice().sort((a, b) => a - b);

const galaxies = {
    id: 'galaxies',
    name: 'ギャラクシー',
    rules: [
        '盤面を、マスの間の線をなぞって、いくつかの領域に分けましょう。白丸（星）は、マスの中心・マスとマスの間の辺の真ん中・マスの角の点のどれかに置かれています。',
        'どの領域にも、白丸がちょうど1つ入ります。しかも、領域は、その白丸を中心に180度回すと、自分にぴったり重なる形（点対称）にします。',
        '白丸の上を、線が通ることはできません。すべてのマスをどれかの領域に入れると完成です。'
    ],
    controls: 'マスの間の線に沿って、点から点へ指をすべらせると線を引きます。線を押すと、その線を消します。',
    controlsShort: '点から点へなぞって線を引く',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：星の領域1つのふち）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 12,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const { count, owners } = countSolutions(puzzle, limit);
        return { count, solution: owners.length ? { edges: edgesOfOwners(puzzle, owners[0]) } : null };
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

    // 解けたか（どの領域も、白丸1つを含んで点対称で、白丸の上を線が通らず、よけいな線がない）と、まちがっているマス
    // まちがいに数えるのは、これ以上線を足しても直らないもの：
    //   白丸の上を通る線（その白丸のマス）・白丸のない領域・白丸が1つだけなのに点対称でない領域
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { regions, owner, split } = analyze(puzzle, state.edges);
        const bad = new Set();
        split.forEach(d => dotCells(puzzle, puzzle.dots[d]).forEach(cell => bad.add(cell)));
        let allOk = split.length === 0;
        for (const region of regions) {
            if (!regionOk(region)) allOk = false;
            if (region.touching.length === 0 || (region.touching.length === 1 && region.inside.length === 1 && !region.symmetric)) {
                region.cells.forEach(cell => bad.add(cell));
            }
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

    // 次の一手：答えにない線があれば消す。なければ、線が足りない星の領域のうち、できかけがいちばん進んでいるものの、ふちを引く
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || galaxies.check(puzzle, state).solved) return null;
        const answer = answerOf(puzzle);
        if (!answer.owners) return null;
        const wrong = state.edges.find(edge => !answer.edges.has(edge));
        if (wrong !== undefined) {
            return { input: { edges: [wrong], value: 0 }, cells: edgeCells(puzzle, wrong), message: 'この線はちがいます。消します' };
        }
        const drawn = new Set(state.edges);
        // 答えの領域ごとに、足りない線
        const groups = puzzle.dots.map(() => ({ cells: [], missing: new Set() }));
        answer.owners.forEach((d, cell) => groups[d].cells.push(cell));
        for (const edge of answer.edges) {
            if (drawn.has(edge)) continue;
            for (const cell of edgeCells(puzzle, edge)) groups[answer.owners[cell]].missing.add(edge);
        }
        const open = groups.map((group, d) => ({ ...group, d })).filter(group => group.missing.size);
        if (!open.length) return null;
        open.sort((x, y) => x.missing.size - y.missing.size || x.cells.length - y.cells.length || x.d - y.d);
        const { cells, missing } = open[0];
        const more = cells.length > 1 ? 'この星の領域は、こうなります' : 'この星は、1マスだけの領域です';
        return { input: { edges: sortNumbers([...missing]), value: 1 }, cells, message: more };
    },

    // 試験用：でたらめな1手（1〜3本の線を引くか、消す）
    randomInput(puzzle, state, random) {
        const total = edgeCount(puzzle);
        const edges = Array.from({ length: 1 + randomInt(random, 3) }, () => randomInt(random, total));
        return { edges: [...new Set(edges)], value: random() < 0.75 ? 1 : 0 };
    },

    render
};

export default galaxies;
