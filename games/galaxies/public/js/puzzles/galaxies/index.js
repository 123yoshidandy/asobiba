/**
 * ギャラクシー（天体ショー）
 * 問題・状態・入力の形は logic.js の先頭。解が1つの問題だけを作る
 * ヒントは、答えにない線を消す手を先に出し、次に、理屈で決まる線を星ごとに理由つきで示す
 *   白丸に接するマス → 点対称 → 白丸とのつながり → 1マスを仮に決めると行き詰まる、の順に調べる
 */

import {
    generate, countSolutions, analyze, regionOk, edgesOfOwners, edgeCount, edgeCells, dotCells, isEdgeList, isDot, hintSolver,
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
// ヒントで示す辺（画面では橙の点線）。wrong は、引いてあるがちがっている線
const edgeMarks = (edges, wrong = false) => edges.map(i => ({ k: 'edge', i, ...(wrong && { wrong }) }));

// dom（マスごとの入りうる星）で、となりと同じ星になれないのにまだ線のない辺
function forcedEdges(puzzle, dom, drawn) {
    const list = [];
    for (let edge = 0; edge < edgeCount(puzzle); edge++) {
        if (drawn.has(edge)) continue;
        const [a, b] = edgeCells(puzzle, edge);
        if (!(dom[a] & dom[b])) list.push(edge);
    }
    return list;
}

// 決まった線を、星ごとにまとめる（大きい盤では、線が少なければ次の星の分も足す。CPU の解く手数を盤の大きさに見合うようにする）
// { edges, cells（その星に決まったマス）, star（星が分かっているか） }
function byStar(puzzle, dom, edges) {
    const groups = puzzle.dots.map((_, d) => ({ bit: 1 << d, edges: edges.filter(edge => edgeCells(puzzle, edge).some(cell => dom[cell] === (1 << d))) }))
        .filter(group => group.edges.length).sort((x, y) => y.edges.length - x.edges.length);
    if (!groups.length) return { edges, cells: [...new Set(edges.flatMap(edge => edgeCells(puzzle, edge)))], star: false };
    const own = new Set();
    let bits = 0;
    for (const group of groups) {
        group.edges.forEach(edge => own.add(edge));
        bits |= group.bit;
        if (own.size >= MIN_EDGES(puzzle)) break;
    }
    return { edges: sortNumbers([...own]), cells: Array.from(dom.keys()).filter(cell => !(dom[cell] & (dom[cell] - 1)) && (dom[cell] & bits)), star: true };
}

const MIN_EDGES = (puzzle) => puzzle.width - 5;

// 理屈で次に引ける線。{ edges, cells, message }。なければ null
function deduceLines(puzzle, drawnEdges, answer) {
    const drawn = new Set(drawnEdges);
    const solver = hintSolver(puzzle, drawnEdges);
    const dom = solver.start();
    const found = (message, extra = []) => {
        const edges = forcedEdges(puzzle, dom, drawn);
        if (!edges.length) return null;
        const part = byStar(puzzle, dom, edges);
        return { edges: part.edges, cells: [...new Set([...part.cells, ...extra])], message: message(part) };
    };
    // 白丸に接するマスどうし
    let hit = found(() => 'となり合うマスが、別々の星に接しています。領域が分かれるので、橙の点線に線を引きます');
    if (hit) return hit;
    solver.narrow(dom, 1);
    hit = found(part => (part.star
        ? '領域は星を中心に点対称です。回した先が盤の外や別の星になるマスは入れないので、橙の点線が境目になります'
        : '点対称を考えると、点線の両側のマスは同じ星に入れません。橙の点線に線を引きます'));
    if (hit) return hit;
    solver.narrow(dom, 2);
    const reach = part => (part.star
        ? '点対称のまま星までつながれるかを考えると、光るマスはこの星に決まります。橙の点線が境目です'
        : '点対称のまま星までつながれるかを考えると、点線の両側のマスは別の星です。橙の点線に線を引きます');
    hit = found(reach);
    if (hit) return hit;
    // 仮に決めると行き詰まる星を消していく。線が引けるようになったら、最後の仮定を理由にする
    for (let tried; (tried = solver.trial(dom));) {
        solver.narrow(dom, 2);
        const { cell, reason } = tried;
        hit = found(() => `点線で囲んだマスを、点線で囲んだ星の領域に入れると、${reason}。入らないので、橙の点線の線が決まります`);
        if (hit) return { ...hit, basis: [cell, ...dotCells(puzzle, puzzle.dots[tried.dot])] };
    }
    return null;
}

const galaxies = {
    id: 'galaxies',
    name: 'ギャラクシー',
    rules: [
        '盤面を、マスの間の線をなぞって、いくつかの領域に分けましょう。白丸（星）は、マスの中心・マスとマスの間の辺の真ん中・マスの角の点のどれかに置かれています。',
        'どの領域にも、白丸がちょうど1つ入ります。しかも、領域は、その白丸を中心に180度回すと、自分にぴったり重なる形（点対称）にします。',
        '白丸の上を、線が通ることはできません。すべてのマスをどれかの領域に入れると完成です。'
    ],
    controls: 'マスの間の線に沿って、点から点へ指をすべらせると線を引きます。辺を押すと、線を引きます。線を押すと、その線を消します。',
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
            return { input: { edges: [wrong], value: 0 }, cells: [...edgeCells(puzzle, wrong), ...edgeMarks([wrong], true)], message: '橙の点線の線はちがいます。消します' };
        }
        const found = deduceLines(puzzle, state.edges);
        if (found) {
            // 仮定の理由は、仮に決めたマスと星（{ k: 'basis', i: マス }）も示す
            const cells = [...found.cells, ...(found.basis ?? []).map(i => ({ k: 'basis', i })), ...edgeMarks(found.edges)];
            return { input: { edges: found.edges, value: 1 }, cells, message: found.message };
        }
        // 理屈で決まらないときは、答えの領域を1つ示す
        const drawn = new Set(state.edges);
        const missing = [...answer.edges].filter(edge => !drawn.has(edge));
        if (!missing.length) return null;
        const d = answer.owners[edgeCells(puzzle, missing[0])[0]];
        const cells = answer.owners.flatMap((owner, cell) => (owner === d ? [cell] : []));
        const edges = missing.filter(edge => edgeCells(puzzle, edge).some(cell => answer.owners[cell] === d));
        return { input: { edges: sortNumbers(edges), value: 1 }, cells: [...cells, ...edgeMarks(edges)], message: '理屈では決めにくいので、光る星の領域の答えを示します（橙の点線に線を引きます）' };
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
