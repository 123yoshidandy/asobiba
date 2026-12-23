/**
 * タタミバリ
 * 問題・状態・入力の形は logic.js の先頭。解が1つの問題だけを作る
 * ヒントは、答えにない線を消す手を先に出し、次に理屈で形が決まる長方形のふちを、理由と一緒に示す
 * ヒントの cells は、長方形（消す線の両側）のマスの番号と、理由になるマス { why: 番号 }
 */

import {
    generate, countSolutions, candidatesOf, regionsOf, regionOk, crossesOf, edgeCount, edgeCells, edgesOfRects, rectEdges,
    isEdgeList, cellsOf, innerEdges, deduceRect, sameRect, SIZES, SQUARE, TALL, WIDE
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

// 形が決まった理由の文
function reasonText(puzzle, found) {
    const name = (k) => SYMBOL_NAMES[puzzle.clues[k][1]];
    const mark = (k) => SYMBOL_NAMES[puzzle.clues[k][1]][0];
    const own = name(found.k);
    const { reason, cell } = found;
    if (!reason) {
        return cell === undefined
            ? `${own} は、ほかの記号や線をよけると、この形しか置けません`
            : `色のマスに届くのは、この ${own} の長方形だけで、形もこれに決まります`;
    }
    if (reason.kind === 'common') return `色のマスは ${mark(reason.clue)} がどう置いても通ります。よけると、${own} はこの形です`;
    if (reason.kind === 'only') return `色のマスに届くのは ${own} だけです。そこを通る形は、これに決まります`;
    if (reason.kind === 'cross') return `${own} のほかの形は、線が十字になるので置けません。これに決まります`;
    const lost = reason.empty === undefined ? '色のマスに届く長方形がなく' : `${mark(reason.empty)} の置き場がなく`;
    if (reason.kind === 'dead') return `${own} をほかの形にすると、${lost}なるものがあります。残るのはこれです`;
    return `${own} を別の形にして先へ進めると、${lost}なります。残るのはこれです`;
}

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

    // 次の一手：答えにない線があれば消す。なければ、理屈で形が決まる長方形のふちを引く。決まらなければ、置き方のいちばん少ない記号の答えを引く
    hint(puzzle, state) {
        if (!validState(puzzle, state) || tatamibari.check(puzzle, state).solved) return null;
        const answer = answerOf(puzzle);
        const wrong = state.edges.find(edge => !answer.edges.has(edge));
        if (wrong !== undefined) {
            return { input: { edges: [wrong], value: 0 }, cells: edgeCells(puzzle, wrong), message: 'この線はちがいます。消します' };
        }
        const drawn = new Set(state.edges);
        const show = (rect, message, why = []) => {
            const cells = cellsOf(rect, puzzle.width);
            const missing = rectEdges(puzzle, rect).filter(edge => !drawn.has(edge));
            return { input: { edges: missing, value: 1 }, cells: [...cells, ...why.filter(x => !cells.includes(x)).map(x => ({ why: x }))], message };
        };
        // ふちの線が足りない、答えの長方形
        const open = answer.rects.filter(rect => rectEdges(puzzle, rect).some(edge => !drawn.has(edge)));
        const found = deduceRect(puzzle, state.edges);
        if (found && open.some(rect => sameRect(rect, found.rect))) {
            const why = found.reason?.why ?? (found.cell === undefined ? [] : [found.cell]);
            return show(found.rect, reasonText(puzzle, found), why);
        }
        if (!open.length) return null;
        const candidates = candidatesOf(puzzle);
        const choices = open.map((rect) => {
            const clue = puzzle.clues.findIndex(([cell]) => cellsOf(rect, puzzle.width).includes(cell));
            const n = candidates.byClue[clue].filter(candidate => !innerEdges(puzzle, candidate.rect).some(edge => drawn.has(edge))).length;
            return { rect, clue, n };
        });
        choices.sort((x, y) => x.n - y.n || x.clue - y.clue);
        const { rect, clue } = choices[0];
        return { ...show(rect, `${SYMBOL_NAMES[puzzle.clues[clue][1]]} の長方形は、こうなります`), answerOnly: true };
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
