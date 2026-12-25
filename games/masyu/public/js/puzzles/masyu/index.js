/**
 * ましゅ
 * 問題・状態・入力の形は logic.js の先頭。全部のマスを通る輪から、付けられる丸をすべて付けて、解が1つのまま外せる丸を外して作る
 * ヒントは、まちがった印を消す → 1つの決まり（マス・丸・小さな輪）で決まる辺 → 1本ためすと行き詰まる辺 → 答えの辺、の順に出す
 * ヒントの cells（光らせるもの）は、マスではなく辺の番号
 */

import { generate, countSolutions, findDeduction, propagate, isSolution, pearlProblems, blockedPearls, geometryOf, modelOf, variantSeed, variantOfSeed, LINE, CROSS, EMPTY, SIZES, WRAP_SIZES } from './logic.js';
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

// 線が決まる決まりの説明（× だけが決まる決まりは、示さない）
const MESSAGES = {
    'cell-continue': () => '線の先は、ここへしか進めません',
    black: () => '黒丸は、そこで曲がり、前後の2マスはまっすぐ進みます。ここに線が入ります',
    white: () => '白丸は、まっすぐ通ります。ここに線が入ります'
};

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

const masyu = {
    id: 'masyu',
    name: 'ましゅ',
    rules: [
        'マスの中心を線でつないで、すべての丸を通る1つの輪を作りましょう。輪は交わったり、枝分かれしたりできません。丸のないマスは、通っても通らなくてもかまいません。',
        '白丸（○）：そのマスはまっすぐ通ります。そして、通り抜ける手前か先のマス（両方でもよい）で曲がります。',
        '黒丸（●）：そのマスで曲がります。そして、曲がった先の2方向とも、となりのマスではまっすぐ進みます。',
        `「盤」で「つながり」を選ぶと、盤の左右の端、上下の端がつながります（大きさは、やさしい ${WRAP_SIZES.easy}×${WRAP_SIZES.easy}・ふつう ${WRAP_SIZES.normal}×${WRAP_SIZES.normal}・むずかしい ${WRAP_SIZES.hard}×${WRAP_SIZES.hard}）。端から外へ出た線は、反対側から入ります。盤の外側の薄い丸は、反対側の丸の写しです。`
    ],
    controls: '下の「線」「×」で付けるものを選び、マスからマスへなぞります。となり合うマスの間を押しても、印を付けられます（同じ印を押すと消えます）。',
    controlsShort: '下で「線」「×」を選び、なぞる',
    difficulties: { easy: '小さい盤', normal: '中くらいの盤', hard: '大きい盤' },
    // CPU が1手（ヒント1つ分：線が決まる1回）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.1,
    variants: {
        label: '盤',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'wrap', label: 'つながり' }],
        seed: variantSeed,
        of: variantOfSeed
    },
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

    // 解けたか（線が1つの輪で、丸がすべて合う）と、ルールに合わない所（線が3本以上出るマス・線が1本で先がすべて × か端のマス・合わなくなった丸）
    check(puzzle, state) {
        if (!validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometryOf(puzzle);
        const lines = state.edges.map(v => v === LINE);
        const errors = [];
        geo.vertexEdges.forEach((edges, cell) => {
            const count = edges.filter(edge => lines[edge]).length;
            const deadEnd = count === 1 && edges.every(edge => state.edges[edge] !== EMPTY);
            if (count > 2 || deadEnd) errors.push({ kind: 'vertex', index: cell });
        });
        const crossed = state.edges.map(v => v === CROSS);
        new Set([...pearlProblems(puzzle, lines), ...blockedPearls(puzzle, crossed)]).forEach(cell => errors.push({ kind: 'pearl', index: cell }));
        const solved = !errors.length && isSolution(puzzle, lines);
        const loop = solved ? [] : closedLoopEdges(geo, lines);
        if (loop.length) {
            loop.forEach(index => errors.push({ kind: 'loop', index }));
            const others = lines.filter(Boolean).length > loop.length;
            errors.push({ kind: 'reason', text: others ? '輪が閉じましたが、ほかにも線があります' : '輪が閉じましたが、丸の決まりに合っていません' });
        }
        return { solved, errors };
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

        // 線を引く手だけを示す。× が決まる段階は、頭の中で × を付けたものとして先へ進める
        const model = modelOf(puzzle);
        const e = toSolver(state);
        // cells は光らせる辺（番号）と、根拠のマス { cell }
        const lineHint = (edges, message, cell) => ({ input: { edges, value: LINE }, cells: cell === undefined ? edges : [...edges, { cell }], message });
        let viaCross = false;
        for (let guard = 0; guard <= geo.edgeCount; guard++) {
            const found = findDeduction(model, e, { preferLine: true });
            if (found?.contradiction) break;
            if (found) {
                if (found.value === 1) {
                    const message = MESSAGES[found.rule](found);
                    return lineHint(found.edges, viaCross ? `まわりの辺が × になるので、${message}` : message, found.cell);
                }
                for (const edge of found.edges) e[edge] = 0;
                viaCross = true;
                continue;
            }

            // 1本ためす：× にすると行き詰まるなら、そこは線。線を引くと行き詰まるなら、× を付けて先へ。線の端の近くから調べる
            const unknown = [];
            for (let edge = 0; edge < geo.edgeCount; edge++) if (e[edge] < 0) unknown.push(edge);
            const nearEnd = (edge) => geo.edgeEnds[edge].some(v => geo.vertexEdges[v].some(x => e[x] === 1));
            unknown.sort((a, b) => Number(nearEnd(b)) - Number(nearEnd(a)));
            let crossed = false;
            for (const edge of unknown) {
                for (const value of [0, 1]) {
                    const trial = e.slice();
                    trial[edge] = value;
                    const stuck = {};
                    if (propagate(model, trial, stuck)) continue;
                    if (value === 0) {
                        const reason = stuck.cell === undefined ? '先で輪がうまく閉じなくなります' : stuck.pearl ? '光っている丸の決まりに合わなくなります' : '光っているマスで線がつながらなくなります';
                        return lineHint([edge], `ここを × にすると、${reason}。線が入ります`, stuck.cell);
                    }
                    e[edge] = 0;
                    viaCross = crossed = true;
                    break;
                }
                if (crossed) break;
            }
            if (!crossed) break;
        }

        // 答えの線を1本教える
        const edge = answer.findIndex((v, i) => v === 1 && state.edges[i] !== LINE);
        return { ...lineHint([edge], 'ここに線が通ります'), answerOnly: true };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { edges: [randomInt(random, geometryOf(puzzle).edgeCount)], value: randomInt(random, 3) };
    },

    render
};

export default masyu;
