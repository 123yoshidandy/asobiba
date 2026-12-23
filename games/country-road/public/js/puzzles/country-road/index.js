/**
 * カントリーロード
 * 問題・状態・入力の形は logic.js の先頭。細い輪を作り、輪の通らないマスのかたまりを1つずつ国に入れ、輪のマスを国へ振り分けて、
 * 国ごとの「通るマスの数」で解が1つになる問題にする
 * ヒントは、まちがった印を消す → 1つの決まりで決まる線 → 1つの国の通り方を調べて決まる線 → 1本・1マス・数手先までためすと決まる線、の順に出す（× は示さず、頭の中で付けて先へ進める）
 * ヒントの cells（光らせるもの）は { k: 'c', i: マス }・{ k: 'e', i: 辺 }・{ k: 'r', i: 国 } の配列
 */

import {
    generate, generateFirst, countSolutions, evaluate, diagnose, findDeduction, applyFound, tryEdges, roomForced, tryCells, tryEdgesDeep, DEEP_BUDGET, startState, geometryOf, modelOf, forgetModel,
    validPuzzle, LINE, CROSS, EMPTY, SIZES, GENERATOR_VERSION, REASON_NAMES
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';

// ふつうの問題は、作り方の版で変わる。保存の続きは、記録した入力を、シードから作り直した問題に当てて再生するので、
// 版のない入力（版 1 で遊んでいた保存）が来たら、問題を版 1 のものに入れ替える（大きさは同じ）。
// 画面とヒントの入力には版が付くので、入れ替わらない。オンラインの部屋は、作った問題そのものを持つので関わらない
const origins = new WeakMap(); // 問題 → 作ったときの { seed, difficulty }
function generateTracked(seed, difficulty = 'normal') {
    const puzzle = generate(seed, difficulty);
    if (difficulty === 'normal') origins.set(puzzle, { seed, difficulty });
    return puzzle;
}
function adoptVersion(puzzle, input) {
    const origin = origins.get(puzzle);
    if (!origin) return;
    origins.delete(puzzle);
    if (input.v === GENERATOR_VERSION) return;
    Object.assign(puzzle, generateFirst(origin.seed, origin.difficulty));
    forgetModel(puzzle);
}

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

// 線が決まる決まりの説明（× だけが決まる決まりは、示さない）
const MESSAGES = {
    'cell-continue': () => '線の先は、ここへしか進めません',
    'cell-forced': (found) => `${FORCED_REASONS[found.reasonName] ?? 'このマスは通ります'}。通せる辺が2本しかないので、2本とも線です`
};

// 入力の形（版を付ける）
const inputOf = (edges, value) => ({ edges, value, v: GENERATOR_VERSION });

// 決まったもの（found。線が決まるもの）を、入力とヒントの光らせるものにする
// basis は、決まりだけでは進まないときに、最後に使った調べ方 { text, mark（根拠）, cells（通ると決まったマス） }。
// それより前は線が決まらなかったので、この線の根拠として示す
function hintOf(found, viaCross, basis) {
    const highlight = [];
    if (found.room !== undefined) highlight.push({ k: 'r', i: found.room });
    if (found.focus !== undefined) highlight.push({ k: 'c', i: found.focus });
    found.edges.forEach(i => highlight.push({ k: 'e', i }));
    if (basis) {
        if (!highlight.some(x => x.k === basis.mark.k && x.i === basis.mark.i)) highlight.unshift(basis.mark);
        const rest = found.rule === 'cell-forced' && basis.cells.includes(found.focus) ? '通せる辺が2本しかないので、2本とも線です' : 'すると、ここに線が入ります';
        return { input: inputOf(found.edges, LINE), cells: highlight, message: `${basis.text}。${rest}` };
    }
    const reasonName = found.reason !== undefined ? REASON_NAMES[found.reason] : undefined;
    const message = MESSAGES[found.rule]({ ...found, reasonName });
    return { input: inputOf(found.edges, LINE), cells: highlight, message: viaCross ? `まわりの辺が × になるので、${message}` : message };
}

const lineHint = (edge, message) => ({ input: inputOf([edge], LINE), cells: [{ k: 'e', i: edge }], message });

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
    controls: '下の「線」「×」で付けるものを選びます。マスからマスへなぞると、通った辺に印が付きます（となり合うマスの間を押してもかまいません。同じ印を押すと消えます）。「×」は、線を引かないとわかった辺のメモです。「×」を選んでマスの真ん中を押すと、そのマスの空いている辺にまとめて × が付きます（もう一度押すと消えます）。',
    controlsShort: '下で「線」「×」を選び、なぞる',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：線が決まる1回）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 5,
    // 遊び方の図（examples.js）
    examples,

    generate: generateTracked,

    solve(puzzle, limit = 2) {
        const { count, edges } = countSolutions(puzzle, limit);
        if (!edges) return { count, solution: null };
        return { count, solution: { edges: edges.map(v => (v === 1 ? LINE : CROSS)) } };
    },

    initialState(puzzle) {
        return { edges: new Array(geometryOf(puzzle).edgeCount).fill(EMPTY) };
    },

    // input：{ edges, value, v（問題の作り方の版） }
    applyInput(puzzle, state, input) {
        if (!input || typeof input !== 'object' || !validPuzzle(puzzle) || !validState(puzzle, state)) return state;
        const geo = geometryOf(puzzle);
        if (!Array.isArray(input.edges) || !input.edges.length) return state;
        if (![EMPTY, LINE, CROSS].includes(input.value) || !input.edges.every(x => Number.isInteger(x) && x >= 0 && x < geo.edgeCount)) return state;
        adoptVersion(puzzle, input);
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
            return { input: inputOf(wrongEdges, EMPTY), cells: wrongEdges.map(i => ({ k: 'e', i })), message: 'まちがった印があります。消しましょう' };
        }

        // 線を引く手だけを示す。× が決まる段階は、頭の中で × を付けたものとして先へ進める
        const solver = toSolver(puzzle, state);
        let viaCross = false;
        let basis = null;
        const budget = { left: DEEP_BUDGET };
        for (let guard = 0; guard <= geo.edgeCount + geo.cellCount; guard++) {
            const found = findDeduction(model, solver);
            if (found?.contradiction) break;
            if (found) {
                if (found.value === 1) return hintOf(found, viaCross, basis);
                applyFound(solver, found);
                viaCross = true;
                continue;
            }
            // 1つの国の通り方をすべて調べる：どれでも通る（通らない）マスを決めて、先へ
            const room = roomForced(model, solver);
            if (room) {
                for (const [cell, value] of room.cells) solver.c[cell] = value;
                basis = { text: '光る国の通り方をすべて考えると、通るマスと通らないマスが決まります', mark: { k: 'r', i: room.room }, cells: room.cells.filter(x => x[1]).map(x => x[0]) };
                continue;
            }
            // 1本ためす：× にすると行き詰まるなら、そこは線。線を引くと行き詰まるなら、× を付けて先へ
            const forced = tryEdges(model, solver);
            if (forced) {
                if (forced.value === 1) return lineHint(forced.edge, `ここを × にすると、先で${forced.reason}。線が入ります`);
                solver.e[forced.edge] = 0;
                viaCross = true;
                continue;
            }
            // 1マスためす：通る・通らないの片方が行き詰まるなら、もう片方に決めて、先へ
            const tried = tryCells(model, solver);
            if (tried) {
                solver.c[tried.cell] = tried.value;
                const [other, result] = tried.value ? ['通らない', '通ります'] : ['通る', '通りません'];
                basis = { text: `光るマスを${other}とすると、先で${tried.reason}。だからこのマスは${result}`, mark: { k: 'c', i: tried.cell }, cells: tried.value ? [tried.cell] : [] };
                continue;
            }
            // 数手先までためす
            const deep = tryEdgesDeep(model, solver, budget);
            if (!deep) break;
            if (deep.value === 1) return lineHint(deep.edge, `ここを × にして何手か進めると、${deep.reason}。線が入ります`);
            solver.e[deep.edge] = 0;
            viaCross = true;
        }

        // 答えの線を1つ教える（引いた線の先を、先に）
        const missing = answer.edges.flatMap((v, edge) => (v === 1 && state.edges[edge] !== LINE ? [edge] : []));
        const nearLine = (edge) => geo.edgeEnds[edge].some(v => geo.vertexEdges[v].some(x => state.edges[x] === LINE));
        return { ...lineHint(missing.find(nearLine) ?? missing[0], 'ここに線が通ります'), answerOnly: true };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const geo = geometryOf(puzzle);
        return inputOf([Math.floor(random() * geo.edgeCount)], Math.floor(random() * 3));
    },

    render
};

export default countryRoad;
