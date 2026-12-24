/**
 * シンプルループ
 * 問題・状態・入力の形は logic.js の先頭。細い輪を作り、輪の通らないマスを黒マスにして、黒マスを減らしながら、解が1つのままの問題にする
 * ヒントは、まちがった印を消す → 1つの決まり（マス・輪）で決まる印 → 1つためすと行き詰まる印 → 答えの印、の順に出す
 * ヒントの cells（光らせるもの）は { k: 'c', i: マス }・{ k: 'e', i: 辺 }・{ k: 'x', i: 辺 }（理由にした × の候補。盤には入れない）の配列
 */

import {
    generate, countSolutions, evaluate, findDeduction, applyFound, propagate, startState, geometryOf, modelOf,
    LINE, CROSS, EMPTY, SIZES
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';

// 答え（辺ごとに 1 線・0 ×）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function answerOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1));
    }
    return solutionCache.get(key);
}

const validPuzzle = (puzzle) => Number.isInteger(puzzle?.width) && Number.isInteger(puzzle?.height) && Array.isArray(puzzle?.blocks);

const validState = (puzzle, state) => {
    const geo = geometryOf(puzzle);
    return Array.isArray(state?.edges) && state.edges.length === geo.edgeCount && state.edges.every(v => v === EMPTY || v === LINE || v === CROSS);
};

// 状態を、解くときの値（辺は -1 未定・0 ×・1 線）にする
function toSolver(puzzle, state) {
    const s = startState(modelOf(puzzle));
    state.edges.forEach((v, edge) => { if (v === LINE) s.e[edge] = 1; else if (v === CROSS) s.e[edge] = 0; });
    return s;
}

// 線が決まる決まりの説明（× だけが決まる決まりは、示さない）
const MESSAGES = {
    'cell-continue': () => '線の先は、ここへしか進めません',
    'cell-pair': () => 'どのマスも線が2本通ります。通せる辺が2本しかないので、2本とも線が入ります'
};

// × にした理由（盤にない × を、ヒントで見せるときに言う）
const CROSS_REASONS = {
    loop: 'つなぐと小さな輪になる',
    'cell-full': '先のマスに、もう線が2本ある',
    try: '線を引くと、先で行き詰まる'
};

// 決まったもの（found）を、入力とヒントの光らせるものにする
// crossed：頭の中で × にした辺 → 理由。理由のマス（focus）の辺で、盤にまだ × がないものを、× の候補として一緒に見せる
function hintOf(found, model, board, crossed) {
    const highlight = [];
    if (found.focus !== undefined) highlight.push({ k: 'c', i: found.focus });
    found.edges.forEach(i => highlight.push({ k: 'e', i }));
    const around = found.focus === undefined ? [] : model.geo.vertexEdges[found.focus];
    const crosses = around.filter(edge => crossed.has(edge) && board[edge] !== CROSS);
    crosses.forEach(i => highlight.push({ k: 'x', i }));
    let message = MESSAGES[found.rule](found);
    if (crosses.length) {
        const reasons = [...new Set(crosses.map(edge => CROSS_REASONS[crossed.get(edge)]))].join('／');
        message = `色の × の辺は通せません（${reasons}）。だから、${message}`;
    }
    return { input: { edges: found.edges, value: LINE }, cells: highlight, message };
}

// 線がたどる輪（閉じたもの）を、マスの並びの配列で返す
function closedLoops(geo, lines) {
    const seen = new Uint8Array(geo.edgeCount);
    const loops = [];
    for (let start = 0; start < geo.edgeCount; start++) {
        if (!lines[start] || seen[start]) continue;
        const cells = [];
        let at = geo.edgeEnds[start][0];
        let current = start;
        let closed = false;
        while (current >= 0 && !seen[current]) {
            seen[current] = 1;
            const [a, b] = geo.edgeEnds[current];
            at = a === at ? b : a;
            cells.push(at);
            current = geo.vertexEdges[at].find(edge => edge !== current && lines[edge]) ?? -1;
            if (current === start) closed = true;
        }
        if (closed) loops.push(cells);
    }
    return loops;
}

const simpleLoop = {
    id: 'simple-loop',
    name: 'シンプルループ',
    rules: [
        '黒いマスは通れません。黒いマス以外の、すべてのマスを通ります。',
        'どのマスも、ちょうど1回ずつ通ります（通らないマスや、2回通るマスはありません）。',
        '線は、マスの中心を結ぶ縦横の線で引き、全体で1つの輪になります。輪は交わったり、枝分かれしたりしません。'
    ],
    controls: '下の「線」「×」で付けるものを選びます。マスからマスへなぞると、通った辺に印が付きます（となり合うマスの間を押してもかまいません。同じ印を押すと消えます）。「×」は、線を引かないとわかった辺のメモです。',
    controlsShort: '下で「線」「×」を選び、なぞる',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：線が決まる1回）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2.4,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, edges } = countSolutions(puzzle, limit);
        if (!edges) return { count, solution: null };
        return { count, solution: { edges: edges.map(v => (v === 1 ? LINE : CROSS)) } };
    },

    initialState(puzzle) {
        return { edges: new Array(geometryOf(puzzle).edgeCount).fill(EMPTY) };
    },

    // input：{ edges, value }。黒マスにつながる辺は付けない
    applyInput(puzzle, state, input) {
        if (!input || typeof input !== 'object' || !validPuzzle(puzzle) || !validState(puzzle, state)) return state;
        const geo = geometryOf(puzzle);
        const model = modelOf(puzzle);
        if (!Array.isArray(input.edges) || !input.edges.length) return state;
        if (![EMPTY, LINE, CROSS].includes(input.value) || !input.edges.every(x => Number.isInteger(x) && x >= 0 && x < geo.edgeCount)) return state;
        const targets = input.edges.filter(edge => !model.blocked[edge] && state.edges[edge] !== input.value);
        if (!targets.length) return state;
        const edges = state.edges.slice();
        targets.forEach(edge => { edges[edge] = input.value; });
        return { edges };
    },

    // 解けたか（線が全部のマスを通る1つの輪か）と、ルールに合わない所
    // 線が3本以上出るマス（kind 'vertex'）、すべてのマスを通らずに閉じた輪のマス（kind 'loop'）
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometryOf(puzzle);
        const model = modelOf(puzzle);
        const lines = state.edges.map(v => v === LINE);
        const degree = geo.vertexEdges.map(edges => edges.filter(edge => lines[edge]).length);
        const errors = [];
        for (let cell = 0; cell < geo.cellCount; cell++) {
            if (degree[cell] > 2 || (model.isBlock[cell] && degree[cell])) errors.push({ kind: 'vertex', index: cell });
        }
        if (!errors.length) {
            for (const loop of closedLoops(geo, lines)) {
                if (loop.length < model.freeCount) loop.forEach(cell => errors.push({ kind: 'loop', index: cell }));
            }
        }
        if (errors.length) return { solved: false, errors };
        return { solved: evaluate(puzzle, lines), errors };
    },

    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || simpleLoop.check(puzzle, state).solved) return null;
        const geo = geometryOf(puzzle);
        const model = modelOf(puzzle);
        const answer = answerOf(puzzle);

        // まちがった印があれば、まとめて消す
        const wrongEdges = [];
        state.edges.forEach((v, edge) => {
            if ((v === LINE && answer.edges[edge] !== 1) || (v === CROSS && answer.edges[edge] === 1)) wrongEdges.push(edge);
        });
        if (wrongEdges.length) {
            return { input: { edges: wrongEdges, value: EMPTY }, cells: wrongEdges.map(i => ({ k: 'e', i })), message: 'まちがった印があります。消しましょう' };
        }

        // 線を引く手だけを示す。× が決まる段階は、頭の中で × を付けたものとして先へ進める
        const base = toSolver(puzzle, state);
        const lineHint = (edge, message) => ({ input: { edges: [edge], value: LINE }, cells: [{ k: 'e', i: edge }], message });
        const crossed = new Map(); // 頭の中で × にした辺 → 理由
        for (let guard = 0; guard <= geo.edgeCount; guard++) {
            const found = findDeduction(model, base);
            if (found?.contradiction) break;
            if (found) {
                if (found.value === 1) return hintOf(found, model, state.edges, crossed);
                applyFound(base, found);
                found.edges.forEach(edge => crossed.set(edge, found.rule));
                continue;
            }

            // 1つためす：× にすると行き詰まるなら、そこは線。線を引くと行き詰まるなら、× を付けて先へ。線の端の近くから調べる
            const unknownEdges = [];
            for (let edge = 0; edge < geo.edgeCount; edge++) if (base.e[edge] < 0) unknownEdges.push(edge);
            const nearEnd = (edge) => geo.edgeEnds[edge].some(v => geo.vertexEdges[v].some(x => base.e[x] === 1));
            unknownEdges.sort((a, b) => Number(nearEnd(b)) - Number(nearEnd(a)));
            let advanced = false;
            for (const edge of unknownEdges) {
                for (const value of [0, 1]) {
                    const trial = { e: base.e.slice() };
                    trial.e[edge] = value;
                    if (propagate(model, trial)) continue;
                    if (value === 0) return lineHint(edge, 'ここを × にすると、先で行き詰まります。線が入ります');
                    base.e[edge] = 0;
                    crossed.set(edge, 'try');
                    advanced = true;
                    break;
                }
                if (advanced) break;
            }
            if (!advanced) break;
        }

        // 答えの線を1本教える
        return { ...lineHint(answer.edges.findIndex((v, i) => v === 1 && state.edges[i] !== LINE), 'ここに線が通ります'), answerOnly: true };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const geo = geometryOf(puzzle);
        return { edges: [Math.floor(random() * geo.edgeCount)], value: Math.floor(random() * 3) };
    },

    render
};

export default simpleLoop;
