/**
 * ヤジリン
 * 問題・状態・入力の形は logic.js の先頭。細い輪を作り、輪の通らないマスをヒントのマスから黒マスに変えながら、解が1つのままの問題にする
 * ヒントは、まちがった印を消す → 1つの決まり（マス・矢印・輪）で決まる印 → 1つためすと行き詰まる印 → 答えの印、の順に出す
 * ヒントの cells（光らせるもの）は { k: 'c', i: マス }・{ k: 'e', i: 辺 }・{ k: 'x', i: 辺 }（理由にした × の候補。盤には入れない）の配列
 */

import {
    generate, countSolutions, evaluate, findDeduction, applyFound, propagate, startState, geometryOf, modelOf,
    LINE, CROSS, EMPTY, BLACK, DOT, SIZES
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

// 答え（辺ごとに 1 線・0 ×、マスごとに 1 黒）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function answerOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1));
    }
    return solutionCache.get(key);
}

const validState = (puzzle, state) => {
    const geo = geometryOf(puzzle);
    return Array.isArray(state?.cells) && state.cells.length === geo.cellCount && state.cells.every(v => v === EMPTY || v === BLACK || v === DOT)
        && Array.isArray(state.edges) && state.edges.length === geo.edgeCount && state.edges.every(v => v === EMPTY || v === LINE || v === CROSS);
};

// 状態を、解くときの値（辺は -1 未定・0 ×・1 線、マスは -1 未定・0 白・1 黒）にする
function toSolver(puzzle, state) {
    const s = startState(modelOf(puzzle));
    state.edges.forEach((v, edge) => { if (v === LINE) s.e[edge] = 1; else if (v === CROSS) s.e[edge] = 0; });
    state.cells.forEach((v, cell) => { if (s.c[cell] !== 2) s.c[cell] = v === BLACK ? 1 : v === DOT ? 0 : -1; });
    return s;
}

// 線か黒マスが決まる決まりの説明（× だけが決まる決まりは、示さない）
const MESSAGES = {
    'cell-continue': () => '線の先は、ここへしか進めません',
    'cell-pair': () => '白マスには線が2本通ります。通せる辺が2本しかないので、2本とも線が入ります',
    'dead-end': () => 'このマスは、線を2本通せません。白マスにはなれないので、黒マスです',
    'arrow-all': () => '矢印の先で、黒にできるマスの数が、数字と同じです。すべて黒マスです'
};

// × にした理由（盤にない × を、ヒントで見せるときに言う）
const CROSS_REASONS = {
    'black-cell': '先が黒マス',
    'cell-full': '先のマスに、もう線が2本ある',
    loop: 'つなぐと小さな輪になる',
    'loop-done': '輪がもう閉じている',
    try: '線を引くと、先で行き詰まる'
};

// 決まったもの（found）を、入力とヒントの光らせるものにする
// crossed：頭の中で × にした辺 → 理由。理由のマス（focus）の辺で、盤にまだ × がないものを、× の候補として一緒に見せる
function hintOf(found, geo, board, crossed) {
    const highlight = [];
    if (found.focus !== undefined) highlight.push({ k: 'c', i: found.focus });
    let input;
    if (found.cells) {
        input = { cells: found.cells, cellValue: BLACK };
        found.cells.forEach(i => highlight.push({ k: 'c', i }));
    } else {
        input = { edges: found.edges, value: LINE };
        found.edges.forEach(i => highlight.push({ k: 'e', i }));
    }
    const around = found.focus === undefined ? [] : geo.vertexEdges[found.focus];
    const crosses = around.filter(edge => crossed.has(edge) && board[edge] !== CROSS);
    crosses.forEach(i => highlight.push({ k: 'x', i }));
    let message = MESSAGES[found.rule](found);
    if (crosses.length) {
        const reasons = [...new Set(crosses.map(edge => CROSS_REASONS[crossed.get(edge)]))].join('／');
        message = `色の × の辺は通せません（${reasons}）。だから、${message}`;
    }
    return { input, cells: highlight, message };
}

// 閉じた輪（どのマスも線が2本の、ひとつながりの線）の辺を返す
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

const yajilin = {
    id: 'yajilin',
    name: 'ヤジリン',
    rules: [
        '矢印と数字のマス（ヒント）以外のマスの、いくつかを黒く塗ります。黒マスは、縦や横にとなり合いません（ななめはかまいません）。',
        'ヒントの数字は、矢印の向きにある黒マスの数です（盤の端まで数えます）。',
        '黒マスとヒントのマスを通らず、すべての白マスを1回ずつ通る、1つの輪を作ります。輪は交わったり、枝分かれしたりしません。'
    ],
    controls: '下の「線」「×」「黒」で付けるものを選びます。線・×：マスからマスへなぞると、通った辺に印が付きます（となり合うマスの間を押してもかまいません。同じ印を押すと消えます）。黒：マスを押すと、黒 → 白の点 → なし の順に変わります。',
    controlsShort: '下で「線」「×」「黒」を選んで付ける',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：線が決まる1回）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.5,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, edges, black } = countSolutions(puzzle, limit);
        if (!edges) return { count, solution: null };
        return { count, solution: { cells: black.map(v => (v ? BLACK : EMPTY)), edges: edges.map(v => (v === 1 ? LINE : CROSS)) } };
    },

    initialState(puzzle) {
        const geo = geometryOf(puzzle);
        return { cells: new Array(geo.cellCount).fill(EMPTY), edges: new Array(geo.edgeCount).fill(EMPTY) };
    },

    // input：{ cells, cellValue, edges, value }（どちらかの組だけでもよい）。ヒントのマスの印と、ヒントのマスにつながる辺は付けない
    applyInput(puzzle, state, input) {
        if (!input || typeof input !== 'object' || !validState(puzzle, state)) return state;
        const geo = geometryOf(puzzle);
        const model = modelOf(puzzle);
        const hasCells = Array.isArray(input.cells) && input.cells.length > 0;
        const hasEdges = Array.isArray(input.edges) && input.edges.length > 0;
        if (!hasCells && !hasEdges) return state;
        if (hasCells && (![EMPTY, BLACK, DOT].includes(input.cellValue) || !input.cells.every(x => Number.isInteger(x) && x >= 0 && x < geo.cellCount))) return state;
        if (hasEdges && (![EMPTY, LINE, CROSS].includes(input.value) || !input.edges.every(x => Number.isInteger(x) && x >= 0 && x < geo.edgeCount))) return state;
        let cells = state.cells;
        let edges = state.edges;
        if (hasCells) {
            const targets = input.cells.filter(cell => !model.isClue[cell] && cells[cell] !== input.cellValue);
            if (targets.length) {
                cells = cells.slice();
                targets.forEach(cell => { cells[cell] = input.cellValue; });
            }
        }
        if (hasEdges) {
            const targets = input.edges.filter(edge => !model.blocked[edge] && edges[edge] !== input.value);
            if (targets.length) {
                edges = edges.slice();
                targets.forEach(edge => { edges[edge] = input.value; });
            }
        }
        return cells === state.cells && edges === state.edges ? state : { cells, edges };
    },

    // 解けたか（線が1つの輪で、黒マスの印が線の通らないマスと一致する）と、ルールに合わない所
    // 線が3本以上出るマス・ヒントのマスを通る線（kind 'vertex'）、黒マスの印のとなり合い・線の通る黒マス（kind 'cell'）、数字より黒マスが多いヒント（kind 'clue'）
    check(puzzle, state) {
        if (!validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometryOf(puzzle);
        const model = modelOf(puzzle);
        const lines = state.edges.map(v => v === LINE);
        const degree = geo.vertexEdges.map(edges => edges.filter(edge => lines[edge]).length);
        const marked = (cell) => state.cells[cell] === BLACK;
        const errors = [];
        for (let cell = 0; cell < geo.cellCount; cell++) {
            if (degree[cell] > 2 || (model.isClue[cell] && degree[cell])) errors.push({ kind: 'vertex', index: cell });
            if (!marked(cell)) continue;
            if (degree[cell] || geo.neighbors[cell].some(marked)) errors.push({ kind: 'cell', index: cell });
        }
        for (const { cell, n, ray } of model.clues) {
            if (ray.filter(marked).length > n) errors.push({ kind: 'clue', index: cell });
        }
        if (errors.length) return { solved: false, errors };
        const result = evaluate(puzzle, lines);
        const same = result.ok && state.cells.every((v, cell) => (v === BLACK) === Boolean(result.black[cell]));
        const loop = same ? [] : closedLoopEdges(geo, lines);
        if (loop.length) {
            const others = lines.filter(Boolean).length > loop.length;
            // 輪が正しければ、残りは黒マスを塗るだけなので、赤くしない
            if (!result.ok) loop.forEach(index => errors.push({ kind: 'loop', index }));
            const text = others ? '輪が閉じましたが、ほかにも線があります' : result.ok ? '輪はできました。通らないマスを黒く塗ってください' : '輪が閉じましたが、黒マスの決まりに合っていません';
            errors.push({ kind: 'reason', text });
        }
        return { solved: same, errors };
    },

    hint(puzzle, state) {
        if (!validState(puzzle, state) || yajilin.check(puzzle, state).solved) return null;
        const geo = geometryOf(puzzle);
        const model = modelOf(puzzle);
        const answer = answerOf(puzzle);

        // まちがった印があれば、まとめて消す
        const wrongCells = [];
        const wrongEdges = [];
        state.cells.forEach((v, cell) => {
            if (model.isClue[cell]) { if (v !== EMPTY) wrongCells.push(cell); return; }
            if ((v === BLACK && !answer.black[cell]) || (v === DOT && answer.black[cell])) wrongCells.push(cell);
        });
        state.edges.forEach((v, edge) => {
            if ((v === LINE && answer.edges[edge] !== 1) || (v === CROSS && answer.edges[edge] === 1)) wrongEdges.push(edge);
        });
        if (wrongCells.length || wrongEdges.length) {
            const input = {};
            if (wrongCells.length) { input.cells = wrongCells; input.cellValue = EMPTY; }
            if (wrongEdges.length) { input.edges = wrongEdges; input.value = EMPTY; }
            return {
                input,
                cells: [...wrongCells.map(i => ({ k: 'c', i })), ...wrongEdges.map(i => ({ k: 'e', i }))],
                message: 'まちがった印があります。消しましょう'
            };
        }

        // 線を引く手と黒マスだけを示す。× が決まる段階は、頭の中で × を付けたものとして先へ進める
        const base = toSolver(puzzle, state);
        const lineHint = (edge, message) => ({ input: { edges: [edge], value: LINE }, cells: [{ k: 'e', i: edge }], message });
        const blackHint = (cell, message) => ({ input: { cells: [cell], cellValue: BLACK }, cells: [{ k: 'c', i: cell }], message });
        const crossed = new Map(); // 頭の中で × にした辺 → 理由
        for (let guard = 0; guard <= geo.edgeCount + geo.cellCount; guard++) {
            const found = findDeduction(model, base);
            if (found?.contradiction) break;
            if (found) {
                if (found.cells || found.value === 1) return hintOf(found, geo, state.edges, crossed);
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
                    const trial = { e: base.e.slice(), c: base.c.slice() };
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
            if (advanced) continue;
            for (const cell of model.free.filter(x => base.c[x] < 0 && answer.black[x])) {
                const trial = { e: base.e.slice(), c: base.c.slice() };
                trial.c[cell] = 0;
                if (propagate(model, trial)) continue;
                return blackHint(cell, 'ここを白にすると、先で行き詰まります。黒マスです');
            }
            break;
        }

        // 答えを1つ教える：線、なければ黒マス
        const edge = answer.edges.findIndex((v, i) => v === 1 && state.edges[i] !== LINE);
        if (edge >= 0) return { ...lineHint(edge, 'ここに線が通ります'), answerOnly: true };
        return { ...blackHint(model.free.find(x => answer.black[x] && state.cells[x] !== BLACK), 'ここは黒マスです'), answerOnly: true };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const geo = geometryOf(puzzle);
        if (random() < 0.4) return { cells: [randomInt(random, geo.cellCount)], cellValue: randomInt(random, 3) };
        return { edges: [randomInt(random, geo.edgeCount)], value: randomInt(random, 3) };
    },

    render
};

export default yajilin;
