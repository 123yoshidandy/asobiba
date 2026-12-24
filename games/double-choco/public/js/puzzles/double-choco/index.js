/**
 * ダブルチョコ
 * 問題・状態・入力の形は logic.js の先頭。解が1つの問題だけを出す
 * ヒントは、答えにない線を消す手を先に出し、次に、入る形が1つしかないマスのブロック、ほかの形だと埋められないマスが残るブロック、
 * どちらもなければ答えのブロック（数字のあるもの・線がすでに多いものを先に）のふちを示す
 * ヒントの cells（光らせるもの）は、ブロックのマスの番号と、理由のマスの { k: 'basis', i: マス }
 */

import {
    generate, countSolutions, candidateBlocks, uncut, groupsOf, edgesOfGroups, edgeCount, edgeCells, isEdgeList, inspect, validPuzzle, SIZES, RULE
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

// 答えの分け方と、置けるブロックの候補。解のない問題（前の版の決まりで作ったもの）なら null
const solutionCache = new Map();
function answerOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        const [ids] = countSolutions(puzzle, 1).solutions;
        const groups = ids && groupsOf(ids);
        const { blocks, complete } = candidateBlocks(puzzle);
        solutionCache.set(key, ids ? { groups, edges: new Set(edgesOfGroups(puzzle, groups)), blocks: complete ? blocks : null } : null);
    }
    return solutionCache.get(key);
}

// 今の線をまたがない候補だけで考えて、まだ囲めていないブロックのうち、形が決まるものを探す。{ group, cell（理由のマス）, only } か null
//   only が true なら、そのマスに入る形が1つしかない。false なら、ほかの形はどれも、埋められないマスを残す
const FEW = 4; // ほかの形を試すのは、候補がこの数までのマスだけ（人が見て確かめられる数）
function forcedBlock(puzzle, state, blocks, open) {
    const total = puzzle.width * puzzle.height;
    const list = uncut(puzzle, blocks, state.edges);
    const byCell = Array.from({ length: total }, () => []);
    list.forEach((block, i) => block.forEach(cell => byCell[cell].push(i)));
    for (const group of open) {
        const cell = group.cells.find(x => byCell[x].length === 1);
        if (cell !== undefined) return { group, cell, only: true };
    }
    // この候補を置くと、入る形のなくなるマスができるか
    const stuck = new Map();
    const leavesGap = (i) => {
        if (!stuck.has(i)) {
            const taken = new Uint8Array(total);
            list[i].forEach(x => { taken[x] = 1; });
            const near = new Set(list[i].flatMap(x => byCell[x].flatMap(k => list[k])));
            stuck.set(i, [...near].some(x => !taken[x] && byCell[x].every(k => list[k].some(y => taken[y]))));
        }
        return stuck.get(i);
    };
    for (const group of open) {
        const key = sortNumbers(group.cells).join();
        for (const cell of group.cells) {
            if (byCell[cell].length > FEW) continue;
            if (byCell[cell].every(i => sortNumbers(list[i]).join() === key || leavesGap(i))) return { group, cell, only: false };
        }
    }
    return null;
}

const validState = (puzzle, state) => Boolean(state) && isEdgeList(puzzle, state.edges) && new Set(state.edges).size === state.edges.length;
const sortNumbers = (list) => list.slice().sort((a, b) => a - b);

const doubleChoco = {
    id: 'double-choco',
    name: 'ダブルチョコ',
    rules: [
        '盤面は、白いマスと灰色のマスに塗り分けられています。マスの間の線をなぞって、盤面をいくつかのブロックに分けましょう。どのブロックも、白いマスのかたまり1つと、灰色のマスのかたまり1つでできています（かたまりは、縦横にひとつながり）。',
        '1つのブロックの白のかたまりと灰色のかたまりは、同じ形・同じ大きさです。回したり裏返したりして重なれば、同じ形です。',
        'マスの中の数字は、そのマスがあるブロックの、白いマスの数（灰色のマスの数と同じ）です。1つのブロックに数字が2つ以上あることも、数字のないこともあります。',
        'すべてのマスをブロックに分け、どのブロックも決まりを満たすと完成です。'
    ],
    controls: 'マスの間の線に沿って、点から点へ指をすべらせると線を引きます。線を押すと、その線を消します。',
    controlsShort: '点から点へなぞって線を引く',
    difficulties: Object.fromEntries(Object.entries(SIZES).map(([id, [w, h]]) => [id, `${w}×${h}`])),
    // CPU が1手（ヒント1つ分：ブロック1つのふち）にかける秒数の目安（ふつうの強さ）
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
        // 決まりの版が合わない入力（前の版の解きかけの記録）は断る。理由は logic.js の RULE
        if (!input || input.rule !== RULE || !validState(puzzle, state)) return state;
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

    // 解けたか（どのブロックも決まりどおりで、余った線もない）と、まちがい（マスの番号と、余った線の { edge }）。中身は logic.js の inspect
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { solved, errors } = inspect(puzzle, state.edges);
        return { solved, errors };
    },

    // 次の一手：答えにない線があれば消す。なければ、ふちの線が足りないブロックを1つ選んで、そのふちを引く
    hint(puzzle, state) {
        if (!validState(puzzle, state) || doubleChoco.check(puzzle, state).solved) return null;
        const answer = answerOf(puzzle);
        if (!answer) return null;
        const wrong = state.edges.find(edge => !answer.edges.has(edge));
        if (wrong !== undefined) {
            return { input: { edges: [wrong], value: 0, rule: RULE }, cells: edgeCells(puzzle, wrong), message: 'この線はちがいます。消します' };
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
        // 数字のあるブロックを先に。次に、足りない線が少ないもの
        open.sort((x, y) => Number(y.clued) - Number(x.clued) || x.missing.length - y.missing.length || x.cells[0] - y.cells[0]);
        const forced = answer.blocks && forcedBlock(puzzle, state, answer.blocks, open);
        const { cells, missing } = forced ? forced.group : open[0];
        const input = { edges: missing, value: 1, rule: RULE };
        if (!forced) return { answerOnly: true, input, cells, message: `白と灰色が${cells.length / 2}マスずつのブロックは、こうなります` };
        return {
            input,
            cells: [...cells, { k: 'basis', i: forced.cell }],
            message: forced.only ? '点線のマスが入るブロックは、この形しかありません' : '点線のマスを別の形のブロックに入れると、どのブロックにも入れないマスが残ります。だから、この形です'
        };
    },

    // 試験用：でたらめな1手（1〜3本の線を引くか、消す）
    randomInput(puzzle, state, random) {
        const total = edgeCount(puzzle);
        const edges = Array.from({ length: 1 + randomInt(random, 3) }, () => randomInt(random, total));
        return { edges: [...new Set(edges)], value: random() < 0.75 ? 1 : 0, rule: RULE };
    },

    render
};

export default doubleChoco;
