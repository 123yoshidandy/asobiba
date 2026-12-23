/**
 * カントリーロード
 * 問題・状態・入力の形は logic.js の先頭。細い輪を作り、輪の通らないマスのかたまりを1つずつ国に入れ、輪のマスを国へ振り分けて、
 * 国ごとの「通るマスの数」で解が1つになる問題にする
 * ヒントは、まちがった印を消す → 1つの決まりで決まる印 → 1つためすと行き詰まる印 → 答えの印、の順に出す
 * ヒントの cells（光らせるもの）は { k: 'c', i: マス }・{ k: 'e', i: 辺 }・{ k: 'r', i: 国 } の配列
 */

import {
    generate, countSolutions, evaluate, diagnose, findDeduction, propagate, startState, geometryOf, modelOf, validPuzzle,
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

// マスが通ると決まった理由
const FORCED_REASONS = {
    'room-need': 'この国は、数字の数だけマスを通る必要があり、通れるマスがほかにありません',
    'room-any': 'この国は、1マスは通らなくてはなりません',
    adjacent: 'となりの国の、通らないマスにとなり合っているので（国をまたいで、通らないマスはとなり合えません）',
    line: 'このマスは線が通っています'
};

const MESSAGES = {
    'cell-empty': () => 'このマスは通らないと決まっています。つながる辺は × です',
    'cell-full': () => 'このマスからは、もう線が2本出ています。ほかの辺は × です',
    'cell-continue': () => '線の先は、ここへしか進めません',
    'cell-forced': (found) => `${FORCED_REASONS[found.reasonName] ?? 'このマスは通ります'}。通せる辺が2本しかないので、2本とも線です`,
    'cell-isolated': () => 'このマスは、線が1本しか通せません。輪は2本ずつ通るので、このマスは通りません。× です',
    'room-full': () => 'この国は、数字の数だけ通りました。ほかのマスは通りません。辺は × です',
    link: () => 'このマスを通ると、この国の通らないマスが2つに分かれてしまいます。このマスは通りません。辺は × です',
    loop: () => 'ここをつなぐと、ほかのマスを通る前に、輪が閉じてしまいます。× です',
    'loop-done': () => '輪ができました。残りの辺は × です'
};

// 決まったもの（found）を、入力とヒントの光らせるものにする
function hintOf(found, solver) {
    const highlight = [];
    if (found.room !== undefined) highlight.push({ k: 'r', i: found.room });
    if (found.focus !== undefined) highlight.push({ k: 'c', i: found.focus });
    found.edges.forEach(i => highlight.push({ k: 'e', i }));
    const reasonName = found.reason !== undefined ? ['', 'room-full', 'room-need', 'room-any', 'adjacent', 'link', 'line'][found.reason] : undefined;
    return { input: { edges: found.edges, value: found.value === 1 ? LINE : CROSS }, cells: highlight, message: MESSAGES[found.rule]({ ...found, reasonName, solver }) };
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

const countryRoad = {
    id: 'country-road',
    name: 'カントリーロード',
    rules: [
        '盤面は、太い線で「国」に分かれています。マスの中心を縦横の線で結んで、1つの閉じた輪を作ります。輪は交わったり、枝分かれしたりしません。',
        '輪は、すべての国を通ります（どの国も1マス以上）。国に数字があれば、輪はその国のマスを、数字と同じ数だけ通ります。',
        '輪が通らないマスは、同じ国の中で、縦横につながって1つのかたまりになります（国の中で2つ以上に分かれません）。',
        '別の国の、輪が通らないマスどうしは、縦横にとなり合いません。'
    ],
    controls: '下の「線」「×」で付けるものを選びます。マスからマスへなぞると、通った辺に印が付きます（となり合うマスの間を押してもかまいません。同じ印を押すと消えます）。「×」は、線を引かないとわかった辺のメモです。',
    controlsShort: '下で「線」「×」を選び、なぞる',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：1つの決まりで決まる印）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 1.8,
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

    // input：{ edges, value }
    applyInput(puzzle, state, input) {
        if (!input || typeof input !== 'object' || !validPuzzle(puzzle) || !validState(puzzle, state)) return state;
        const geo = geometryOf(puzzle);
        if (!Array.isArray(input.edges) || !input.edges.length) return state;
        if (![EMPTY, LINE, CROSS].includes(input.value) || !input.edges.every(x => Number.isInteger(x) && x >= 0 && x < geo.edgeCount)) return state;
        const targets = input.edges.filter(edge => state.edges[edge] !== input.value);
        if (!targets.length) return state;
        const edges = state.edges.slice();
        targets.forEach(edge => { edges[edge] = input.value; });
        return { edges };
    },

    // 解けたか（ルールをすべて満たす1つの輪か）と、いまの印だけで、まちがいとわかる所
    //   vertex：線が3本以上出るマス　loop：輪が1つでないときの、線のマス
    //   over：通ったマスが、数字より多い国（index は国の番号）　gap：別の国の、線の出ないマスどうしが、となり合うマス
    //   short：通ったマスが、数字より少ない国　room：通らない国・通らないマスが2つ以上に分かれた国（index は国の番号）
    //   reason：輪が閉じたのに解けていないとき、どのルールに反するか（rule と text。盤の下に一言で出す）
    // 線が足りないだけのものは、まちがいにしない。輪が閉じたあとだけ、足りない・反するルールまで知らせる
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometryOf(puzzle);
        const model = modelOf(puzzle);
        const lines = state.edges.map(v => v === LINE);
        const degree = geo.vertexEdges.map(edges => edges.filter(edge => lines[edge]).length);
        const errors = [];
        for (let cell = 0; cell < geo.cellCount; cell++) {
            if (degree[cell] > 2) errors.push({ kind: 'vertex', index: cell });
        }
        for (let r = 0; r < model.roomCount; r++) {
            if (!model.clue[r]) continue;
            let v = 0;
            for (const cell of model.roomCells[r]) if (degree[cell]) v++;
            if (v > model.clue[r]) errors.push({ kind: 'over', index: r });
        }
        // 辺がすべて × のマス（通らないと印を付けたマス）が、別の国でとなり合う
        const blank = geo.vertexEdges.map(edges => edges.every(edge => state.edges[edge] === CROSS));
        for (let cell = 0; cell < geo.cellCount; cell++) {
            if (blank[cell] && model.across[cell].some(n => blank[n])) errors.push({ kind: 'gap', index: cell });
        }
        const solved = !errors.length && evaluate(puzzle, lines);
        if (!solved && closedLoops(geo, lines).length) {
            // 輪が閉じたのに誤り：反するルールの該当箇所と、一言の理由を足す（いまのまちがいと重なるものは足さない）
            const found = diagnose(puzzle, lines);
            if (found) {
                const add = (kind, index) => { if (!errors.some(x => x.kind === kind && x.index === index)) errors.push({ kind, index }); };
                const cellKind = { branch: 'vertex', stray: 'loop', gap: 'gap' }[found.rule];
                if (cellKind) found.cells.forEach(cell => add(cellKind, cell));
                found.rooms.forEach(r => add(found.roomKinds?.[r] ?? 'room', r));
                errors.push({ kind: 'reason', rule: found.rule, text: found.text });
            }
        }
        if (errors.length) return { solved: false, errors };
        return { solved, errors };
    },

    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || countryRoad.check(puzzle, state).solved) return null;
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

        // 1つの決まりで決まる印
        const base = toSolver(puzzle, state);
        const found = findDeduction(model, { e: base.e.slice(), c: base.c.slice(), w: base.w.slice() });
        if (found && !found.contradiction) return hintOf(found, base);

        // 1つためす：線を引くと行き詰まるなら ×、× にすると行き詰まるなら線。線の端の近くから調べる
        const unknownEdges = [];
        for (let edge = 0; edge < geo.edgeCount; edge++) if (base.e[edge] < 0) unknownEdges.push(edge);
        const nearEnd = (edge) => geo.edgeEnds[edge].some(v => geo.vertexEdges[v].some(x => base.e[x] === 1));
        unknownEdges.sort((a, b) => Number(nearEnd(b)) - Number(nearEnd(a)));
        for (const edge of unknownEdges) {
            for (const value of [1, 0]) {
                const trial = { e: base.e.slice(), c: base.c.slice(), w: base.w.slice() };
                trial.e[edge] = value;
                if (propagate(model, trial)) continue;
                return value === 1
                    ? { input: { edges: [edge], value: CROSS }, cells: [{ k: 'e', i: edge }], message: 'ここに線を引くと、先で行き詰まります。× です' }
                    : { input: { edges: [edge], value: LINE }, cells: [{ k: 'e', i: edge }], message: 'ここを × にすると、先で行き詰まります。線が入ります' };
            }
        }

        // 答えを1つ教える：線か ×（未定の辺）
        const edge = unknownEdges.find(x => answer.edges[x] === 1) ?? unknownEdges[0];
        return answer.edges[edge] === 1
            ? { input: { edges: [edge], value: LINE }, cells: [{ k: 'e', i: edge }], message: 'ここに線が通ります' }
            : { input: { edges: [edge], value: CROSS }, cells: [{ k: 'e', i: edge }], message: 'ここには線が通りません' };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const geo = geometryOf(puzzle);
        return { edges: [Math.floor(random() * geo.edgeCount)], value: Math.floor(random() * 3) };
    },

    render
};

export default countryRoad;
