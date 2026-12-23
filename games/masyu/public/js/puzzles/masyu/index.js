/**
 * ましゅ
 * 問題・状態・入力の形は logic.js の先頭。全部のマスを通る輪から、付けられる丸をすべて付けて、解が1つのまま外せる丸を外して作る
 * ヒントは、まちがった印を消す → 1つの決まり（マス・丸・小さな輪）で決まる辺 → 1本ためすと行き詰まる辺 → 答えの辺、の順に出す
 * ヒントの cells（光らせるもの）は、マスではなく辺の番号
 */

import { generate, countSolutions, findDeduction, propagate, isSolution, pearlProblems, geometryOf, modelOf, LINE, CROSS, EMPTY, SIZES } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

// 答え（辺ごとに 1 線・0 ×）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function solutionEdges(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1).edges);
    }
    return solutionCache.get(key);
}

const validState = (puzzle, state) => Array.isArray(state?.edges) && state.edges.length === geometryOf(puzzle).edgeCount
    && state.edges.every(v => v === EMPTY || v === LINE || v === CROSS);

// 状態を、解くときの値（-1 未定・0 ×・1 線）にする
const toSolver = (state) => Int8Array.from(state.edges, v => (v === LINE ? 1 : v === CROSS ? 0 : -1));

const MESSAGES = {
    'cell-full': () => 'このマスからは、もう線が2本出ています。ほかの辺は × です',
    'cell-continue': () => '線の先は、ここへしか進めません',
    'cell-dead': () => 'このマスからは、ほかへ進む道がありません。この辺は × です',
    black: (found) => (found.value === 1
        ? '黒丸は、そこで曲がり、前後の2マスはまっすぐ進みます。ここに線が入ります'
        : '黒丸は、そこで曲がり、前後の2マスはまっすぐ進みます。ここには線を引けません'),
    white: (found) => (found.value === 1
        ? '白丸は、まっすぐ通ります。ここに線が入ります'
        : '白丸は、まっすぐ通り、前後のどちらかのマスで曲がります。ここには線を引けません'),
    loop: () => 'ここをつなぐと、輪が閉じてしまいます（ほかに線が残るか、通っていない丸があります）。× です',
    'loop-done': () => '輪ができました。残りの辺は × です'
};

const masyu = {
    id: 'masyu',
    name: 'ましゅ',
    rules: [
        'マスの中心を線でつないで、すべての丸を通る1つの輪を作りましょう。輪は交わったり、枝分かれしたりできません。丸のないマスは、通っても通らなくてもかまいません。',
        '白丸（○）：そのマスはまっすぐ通ります。そして、通り抜ける手前か先のマス（両方でもよい）で曲がります。',
        '黒丸（●）：そのマスで曲がります。そして、曲がった先の2方向とも、となりのマスではまっすぐ進みます。'
    ],
    controls: '下の「線」「×」で付けるものを選び、マスからマスへなぞります。となり合うマスの間を押しても、印を付けられます（同じ印を押すと消えます）。',
    controlsShort: '下で「線」「×」を選び、なぞる',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：1つの決まりで決まる辺）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 1.7,
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, edges } = countSolutions(puzzle, limit);
        return { count, solution: edges ? { edges: edges.map(v => (v === 1 ? LINE : CROSS)) } : null };
    },

    initialState: (puzzle) => ({ edges: new Array(geometryOf(puzzle).edgeCount).fill(EMPTY) }),

    applyInput(puzzle, state, input) {
        const count = geometryOf(puzzle).edgeCount;
        if (!input || !Array.isArray(input.edges) || !input.edges.length || ![EMPTY, LINE, CROSS].includes(input.value)) return state;
        if (!input.edges.every(edge => Number.isInteger(edge) && edge >= 0 && edge < count)) return state;
        if (input.edges.every(edge => state.edges[edge] === input.value)) return state;
        const edges = state.edges.slice();
        input.edges.forEach(edge => { edges[edge] = input.value; });
        return { edges };
    },

    // 解けたか（線が1つの輪で、丸がすべて合う）と、ルールに合わない所（線が3本以上出るマス・合わなくなった丸）
    check(puzzle, state) {
        if (!validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometryOf(puzzle);
        const lines = state.edges.map(v => v === LINE);
        const errors = [];
        geo.vertexEdges.forEach((edges, cell) => {
            if (edges.filter(edge => lines[edge]).length > 2) errors.push({ kind: 'vertex', index: cell });
        });
        pearlProblems(puzzle, lines).forEach(cell => errors.push({ kind: 'pearl', index: cell }));
        return { solved: !errors.length && isSolution(puzzle, lines), errors };
    },

    hint(puzzle, state) {
        if (!validState(puzzle, state) || masyu.check(puzzle, state).solved) return null;
        const geo = geometryOf(puzzle);
        const answer = solutionEdges(puzzle);
        const wrong = [];
        state.edges.forEach((value, edge) => {
            if ((value === LINE && answer[edge] !== 1) || (value === CROSS && answer[edge] === 1)) wrong.push(edge);
        });
        if (wrong.length) return { input: { edges: wrong, value: EMPTY }, cells: wrong, message: 'まちがった印があります。消しましょう' };

        const model = modelOf(puzzle);
        const e = toSolver(state);
        const found = findDeduction(model, e, { preferLine: true });
        if (found && !found.contradiction) {
            return { input: { edges: found.edges, value: found.value === 1 ? LINE : CROSS }, cells: found.edges, message: MESSAGES[found.rule](found) };
        }

        // 1本ためす：線を引く（× にする）と行き詰まるなら、その逆。線の端の近くから調べる
        const unknown = [];
        for (let edge = 0; edge < geo.edgeCount; edge++) if (e[edge] < 0) unknown.push(edge);
        const nearEnd = (edge) => geo.edgeEnds[edge].some(v => geo.vertexEdges[v].some(x => e[x] === 1));
        unknown.sort((a, b) => Number(nearEnd(b)) - Number(nearEnd(a)));
        for (const edge of unknown) {
            for (const value of [1, 0]) {
                const trial = e.slice();
                trial[edge] = value;
                if (propagate(model, trial)) continue;
                return value === 1
                    ? { input: { edges: [edge], value: CROSS }, cells: [edge], message: 'ここに線を引くと、先で行き詰まります。× です' }
                    : { input: { edges: [edge], value: LINE }, cells: [edge], message: 'ここを × にすると、先で行き詰まります。線が入ります' };
            }
        }
        const edge = unknown.find(x => answer[x] === 1) ?? unknown[0];
        return { input: { edges: [edge], value: answer[edge] === 1 ? LINE : CROSS }, cells: [edge], message: answer[edge] === 1 ? 'ここに線が通ります' : 'ここには線が通りません' };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { edges: [randomInt(random, geometryOf(puzzle).edgeCount)], value: randomInt(random, 3) };
    },

    render
};

export default masyu;
