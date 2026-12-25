/**
 * スリザーリンク
 * 問題・状態・入力の形は logic.js の先頭。輪をでたらめに作り、解が1つのまま外せる数字を外して作る
 * ヒントは、まちがった印を消す → 1つの決まり（数字・点・小さな輪）で決まる線 → 1本 × にすると行き詰まる線 → 答えの線、の順に出す。× を付ける手は示さない
 * ヒントの cells（光らせるもの）は { k: 'e'|'c'|'v'|'x', i } の配列（辺・マス・点・薄い ×）
 */

import { generate, generateFirst, solveByTrial, countSolutions, findDeduction, propagate, isSolution, geometryOf, LINE, CROSS, EMPTY, SIZES, GENERATOR_VERSION, variantSeed, variantOfSeed } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

// ふつう・むずかしいの問題は、作り方の版で変わる。保存の続きは、記録した入力を、シードから作り直した問題に当てて再生するので、
// 版のない入力（版 1 で遊んでいた保存）が来たら、問題を版 1 のものに入れ替える。
// 画面とヒントの入力には版が付くので、入れ替わらない。オンラインの部屋は、作った問題そのものを持つので関わらない
const origins = new WeakMap(); // 問題 → 作ったときの { seed, difficulty }
function generateTracked(seed, difficulty = 'normal') {
    const puzzle = generate(seed, difficulty);
    if (difficulty !== 'easy' && !puzzle.shape) origins.set(puzzle, { seed, difficulty });
    return puzzle;
}
function adoptVersion(puzzle, input) {
    const origin = origins.get(puzzle);
    if (!origin) return;
    origins.delete(puzzle);
    if (input.v !== GENERATOR_VERSION) Object.assign(puzzle, generateFirst(origin.seed, origin.difficulty));
}

// 入力の形（版を付ける）
const inputOf = (edges, value) => ({ edges, value, v: GENERATOR_VERSION });

// 答え（辺ごとに 1 線・0 ×）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function solutionEdges(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        // 仮置き1段で解ける問題はそれで解く（場合分けの探索は、盤が大きいと手数が足りないことがある）
        solutionCache.set(key, Array.from(solveByTrial(puzzle) ?? countSolutions(puzzle, 1).edges));
    }
    return solutionCache.get(key);
}

const validState = (puzzle, state) => Array.isArray(state?.edges) && state.edges.length === geometryOf(puzzle).edgeCount
    && state.edges.every(v => v === EMPTY || v === LINE || v === CROSS);

// 状態を、解くときの値（-1 未定・0 ×・1 線）にする
const toSolver = (state) => Int8Array.from(state.edges, v => (v === LINE ? 1 : v === CROSS ? 0 : -1));

// 光らせるもの：{ k: 'e', i: 辺 }（引く線）・{ k: 'c', i: マス }・{ k: 'v', i: 点 }（根拠）・{ k: 'x', i: 辺 }（根拠になる、線の引けない辺。薄い × で見せる）
// 線が決まる決まりの、根拠と説明（× だけが決まる決まりは、示さない）
function hintOf(geo, clues, e, state, found) {
    const highlight = found.edges.map(i => ({ k: 'e', i }));
    let around;
    let message;
    if (found.rule === 'cell-need') {
        around = geo.cellEdges[found.cell];
        highlight.push({ k: 'c', i: found.cell });
        message = `この ${clues[found.cell]} は、× でない辺がちょうど ${clues[found.cell]} 本なので、線が入ります`;
    } else {
        around = geo.vertexEdges[found.vertex];
        highlight.push({ k: 'v', i: found.vertex });
        message = 'この点に来た線は、ここへしか進めません';
    }
    const premises = around.filter(edge => e[edge] === 0 && state.edges[edge] === EMPTY);
    premises.forEach(i => highlight.push({ k: 'x', i }));
    if (premises.length) message += '（薄い × は引けない辺）';
    return { input: inputOf(found.edges, LINE), cells: highlight, message };
}

// 仮に決めたあと、行き詰まる所まで決まりを当てて、どこで行き詰まるかを返す
function deadEndOf(geo, clues, trial) {
    for (let guard = 0; guard <= geo.edgeCount; guard++) {
        const found = findDeduction(geo, clues, trial);
        if (!found) break;
        if (found.contradiction) return found;
        for (const edge of found.edges) trial[edge] = found.value;
    }
    return {};
}

function trialHint(geo, clues, e, edge) {
    const trial = e.slice();
    trial[edge] = 0;
    const end = deadEndOf(geo, clues, trial);
    const highlight = [{ k: 'e', i: edge }];
    let reason = '先で行き詰まります';
    if (end.cell !== undefined) {
        highlight.push({ k: 'c', i: end.cell });
        reason = `光っている ${clues[end.cell]} の本数が合わなくなります`;
    } else if (end.vertex !== undefined) {
        highlight.push({ k: 'v', i: end.vertex });
        reason = '光っている点で線がつながらなくなります';
    } else if (end.loop) reason = '輪が2つに分かれます';
    return { input: inputOf([edge], LINE), cells: highlight, message: `ここを × にすると、${reason}。線が入ります` };
}

// 1本を仮に決めて行き詰まるものを探す（線の端の近くから。行き詰まるまでが短いものを先に）
// × にすると行き詰まる辺があれば { line: 辺 }。なければ、線を引くと行き詰まる辺を { cross: 辺 }。どちらもなければ null
const TRIAL_STEPS = [8, Infinity];
function tryEdges(geo, clues, e) {
    const unknown = [];
    for (let edge = 0; edge < geo.edgeCount; edge++) if (e[edge] < 0) unknown.push(edge);
    const nearEnd = (edge) => geo.edgeEnds[edge].some(v => geo.vertexEdges[v].some(x => e[x] === 1));
    unknown.sort((a, b) => Number(nearEnd(b)) - Number(nearEnd(a)));
    for (const limit of TRIAL_STEPS) {
        let cross = null;
        for (const edge of unknown) {
            const without = e.slice();
            without[edge] = 0;
            if (!propagate(geo, clues, without, limit)) return { line: edge };
            if (cross !== null) continue;
            const drawn = e.slice();
            drawn[edge] = 1;
            if (!propagate(geo, clues, drawn, limit)) cross = edge;
        }
        if (cross !== null) return { cross };
    }
    return null;
}

// 閉じた輪（どの点も線が2本の、ひとつながりの線）の辺を返す
function closedLoopEdges(geo, lines) {
    const degree = geo.vertexEdges.map(edges => edges.filter(edge => lines[edge]).length);
    const seen = new Uint8Array(geo.edgeCount);
    const closed = [];
    for (let start = 0; start < geo.edgeCount; start++) {
        if (!lines[start] || seen[start]) continue;
        const part = [start];
        seen[start] = 1;
        let loop = true;
        for (let k = 0; k < part.length; k++) {
            for (const v of geo.edgeEnds[part[k]]) {
                if (degree[v] !== 2) loop = false;
                for (const edge of geo.vertexEdges[v]) {
                    if (lines[edge] && !seen[edge]) {
                        seen[edge] = 1;
                        part.push(edge);
                    }
                }
            }
        }
        if (loop) closed.push(...part);
    }
    return closed;
}

const slitherlink = {
    id: 'slitherlink',
    name: 'スリザーリンク',
    rules: [
        '点と点の間に線を引いて、1つの輪を作りましょう。輪は交わったり、枝分かれしたりできません。',
        'マスの数字は、そのマスのまわりの辺（四角は4本・六角は6本・三角は3本）のうち、線を引く辺の数です。数字のないマスは、何本でもかまいません。',
        '線を引かないとわかった辺には × を付けておけます。',
        '四角の盤の解き始めの手がかりは、盤のかどの 3、となり合う 3、0 のとなりの 3 です。タイトル画面の「盤」で、六角のマス（1辺は、やさしい 3・ふつうとむずかしい 4 マス）・三角のマス（1辺は、5・7・8 マス）の盤も選べます。'
    ],
    hintTarget: '次に線が入る辺と、その根拠の数字や点。× を付ける手は示しません',
    controls: '下の「線」「×」で付けるものを選び、辺を押すか、点から点へなぞります。同じ印の辺を押すと消えます。本数がそろった数字（0 も）を押すと、残りの辺にまとめて × が付き、もう一度押すと消えます。',
    controlsShort: '下で「線」「×」を選び、辺をなぞる',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：1つの決まりで決まる辺）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2,
    variants: {
        label: '盤',
        options: [{ id: 'square', label: '四角' }, { id: 'hex', label: '六角' }, { id: 'tri', label: '三角' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    // 遊び方の図（examples.js）
    examples,

    generate: generateTracked,

    solve(puzzle, limit = 2) {
        // 仮置き1段で全部決まれば、解はその1つだけ
        const forced = solveByTrial(puzzle);
        const { count, edges } = forced ? { count: 1, edges: Array.from(forced) } : countSolutions(puzzle, limit);
        return { count, solution: edges ? { edges: edges.map(v => (v === 1 ? LINE : CROSS)) } : null };
    },

    initialState: (puzzle) => ({ edges: new Array(geometryOf(puzzle).edgeCount).fill(EMPTY) }),

    // input：{ edges, value, v（問題の作り方の版） }
    applyInput(puzzle, state, input) {
        const count = geometryOf(puzzle).edgeCount;
        if (!input || !Array.isArray(input.edges) || !input.edges.length || ![EMPTY, LINE, CROSS].includes(input.value)) return state;
        if (!input.edges.every(edge => Number.isInteger(edge) && edge >= 0 && edge < count)) return state;
        adoptVersion(puzzle, input);
        if (input.edges.every(edge => state.edges[edge] === input.value)) return state;
        const edges = state.edges.slice();
        input.edges.forEach(edge => { edges[edge] = input.value; });
        return { edges };
    },

    // 解けたか（線が1つの輪で、数字がすべて合う）と、ルールに合わない所（線が多すぎる数字・× が多くて線が足りなくなる数字・3本以上の線が出る点・線が1本で先がすべて × の点）
    // 輪が閉じたのに解けていないときは、輪の辺（kind 'loop'）と、足りない数字（kind 'cell'）と、一言の理由（kind 'reason'）も返す
    check(puzzle, state) {
        if (!validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometryOf(puzzle);
        const lines = state.edges.map(v => v === LINE);
        const errors = [];
        puzzle.clues.forEach((clue, cell) => {
            if (clue === null) return;
            const count = geo.cellEdges[cell].filter(edge => lines[edge]).length;
            const open = geo.cellEdges[cell].filter(edge => state.edges[edge] === EMPTY).length;
            if (count > clue || count + open < clue) errors.push({ kind: 'cell', index: cell });
        });
        geo.vertexEdges.forEach((edges, vertex) => {
            const count = edges.filter(edge => lines[edge]).length;
            const deadEnd = count === 1 && edges.every(edge => state.edges[edge] !== EMPTY);
            if (count > 2 || deadEnd) errors.push({ kind: 'vertex', index: vertex });
        });
        const solved = !errors.length && isSolution(puzzle, lines);
        const loop = solved ? [] : closedLoopEdges(geo, lines);
        if (loop.length) {
            const others = lines.filter(Boolean).length > loop.length;
            if (!others) {
                puzzle.clues.forEach((clue, cell) => {
                    if (clue !== null && geo.cellEdges[cell].filter(edge => lines[edge]).length < clue && !errors.some(x => x.kind === 'cell' && x.index === cell)) errors.push({ kind: 'cell', index: cell });
                });
            }
            loop.forEach(index => errors.push({ kind: 'loop', index }));
            errors.push({ kind: 'reason', text: others ? '輪が閉じましたが、ほかにも線があります' : '輪が閉じましたが、数字に合わない所があります' });
        }
        return { solved, errors };
    },

    hint(puzzle, state) {
        if (!validState(puzzle, state) || slitherlink.check(puzzle, state).solved) return null;
        const geo = geometryOf(puzzle);
        const answer = solutionEdges(puzzle);
        const wrong = [];
        state.edges.forEach((value, edge) => {
            if ((value === LINE && answer[edge] !== 1) || (value === CROSS && answer[edge] === 1)) wrong.push(edge);
        });
        if (wrong.length) return { input: inputOf(wrong, EMPTY), cells: wrong.map(i => ({ k: 'e', i })), message: 'まちがった印があります。消しましょう' };

        // 線を引く手だけを示す（× は示さない）。× が決まる段階は、頭の中で × を付けたものとして先へ進める
        const e = toSolver(state);
        for (let guard = 0; guard <= geo.edgeCount; guard++) {
            const found = findDeduction(geo, puzzle.clues, e, { preferLine: true });
            if (found?.contradiction) break;
            if (found) {
                if (found.value === 1) return hintOf(geo, puzzle.clues, e, state, found);
                for (const edge of found.edges) e[edge] = 0;
                continue;
            }
            const forced = tryEdges(geo, puzzle.clues, e);
            if (!forced) break;
            if (forced.line !== undefined) return trialHint(geo, puzzle.clues, e, forced.line);
            e[forced.cross] = 0;
        }

        const edge = state.edges.findIndex((v, i) => v === EMPTY && answer[i] === 1);
        return { answerOnly: true, input: inputOf([edge], LINE), cells: [{ k: 'e', i: edge }], message: 'ここに線が通ります' };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return inputOf([randomInt(random, geometryOf(puzzle).edgeCount)], randomInt(random, 3));
    },

    render
};

export default slitherlink;
