/**
 * カントリーロード
 * 問題・状態・入力の形は logic.js の先頭。輪を作り、順に区切って国にして（どの国も1回だけ通る）、国ごとの「通るマスの数」で解が1つになる問題にする
 * ヒントは、まちがった印を消す → 1つの決まりで決まる線 → 1つの国の通り方を調べて決まる線 → 1本・1マス・数手先までためすと決まる線、の順に出す（× だけが決まる手は示さず、付けたものとして先へ進める。
 * 線の根拠にした × のうち、まだ盤にないものは、ヒントに一緒に描いて、なぜ × かを文で添える）
 * ヒントの cells（光らせるもの）は { k: 'c', i: マス }・{ k: 'e', i: 辺 }・{ k: 'r', i: 国 }・{ k: 'x', i: 根拠の × を描く辺 } の配列
 */

import {
    generate, countSolutions, evaluate, diagnose, findDeduction, applyFound, tryEdges, roomForced, tryCells, tryEdgesDeep, DEEP_BUDGET, startState, geometryOf, modelOf, crossings,
    validPuzzle, LINE, CROSS, EMPTY, SIZES, GENERATOR_VERSION, REASON_NAMES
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
    'room-any': 'この国で、通れるマスはここだけです',
    adjacent: '太い線の向こうのマスを通らないので、ここは通ります（両方とも通らないのは、だめです）',
    line: 'このマスは線が通っています'
};

// 線が決まる決まりの説明（× だけが決まる決まりは、示さない）
const MESSAGES = {
    'cell-continue': () => '線の先は、ここへしか進めません',
    'cell-forced': (found) => `${FORCED_REASONS[found.reasonName] ?? 'このマスは通ります'}。通せる辺が2本しかないので、2本とも線です`,
    'border-need': () => 'どの国も、入る線と出る線で、境をちょうど2回越えます。この国で越えられる所は、ここしか残っていません'
};

// 根拠にした × が、なぜ × か（× を決めた決まりごと）
const CROSS_REASONS = {
    'cell-empty': '輪が通らないマス',
    'cell-full': '線がもう2本あるマス',
    'cell-isolated': '線を2本通せないマス',
    'border-full': '入る線と出る線がそろった国の境',
    'inner-full': '数字の数だけつながった国の中',
    'room-full': '数字の数だけ通った国の、残りのマス',
    'room-done': '入って出る道がつながった国の、残りのマス',
    'room-reach': '国の中の道が届かないマス',
    loop: 'つなぐと、輪が早く閉じる所',
    trial: '線を引くと、先で行き詰まる所'
};

// 入力の形（版を付ける）
const inputOf = (edges, value) => ({ edges, value, v: GENERATOR_VERSION });

// 根拠の ×（crosses：辺 → 決まりの名前）のうち、edges にあるものを、ヒントに描くものと、その説明にする
function crossNote(crosses, edges) {
    const used = [...new Set(edges)].filter(edge => crosses.has(edge));
    if (!used.length) return { cells: [], text: '' };
    const reasons = [...new Set(used.map(edge => CROSS_REASONS[crosses.get(edge)]))];
    const text = `（光る × は引けない辺：${reasons.slice(0, 2).join('、')}${reasons.length > 2 ? 'など' : ''}）`;
    return { cells: used.map(i => ({ k: 'x', i })), text };
}

// 線が決まった決まり found が、見ている辺（この中の × が根拠になる）
function edgesBehind(model, s, found, reasonName) {
    const { geo } = model;
    const around = (cells) => cells.flatMap(cell => geo.vertexEdges[cell]);
    if (found.rule === 'border-need') return model.borderEdges[found.room];
    const edges = around([found.focus]);
    if (reasonName === 'adjacent') return edges.concat(around(model.across[found.focus].filter(cell => s.c[cell] === 0)));
    if (reasonName === 'room-need' || reasonName === 'room-any') return edges.concat(around(model.roomCells[model.room[found.focus]].filter(cell => s.c[cell] === 0)));
    return edges;
}

// 決まったもの（found。線が決まるもの）を、入力とヒントの光らせるものにする。crosses は、盤にはまだない、ここまでに決まった ×
// basis は、決まりだけでは進まないときに、最後に使った調べ方 { text, mark（根拠）, cells（通ると決まったマス） }。
// それより前は線が決まらなかったので、この線の根拠として示す（調べるときは、ここまでの × をすべて使うので、× もすべて描く）
function hintOf(model, s, found, crosses, basis) {
    const highlight = [];
    if (found.room !== undefined) highlight.push({ k: 'r', i: found.room });
    if (found.focus !== undefined) highlight.push({ k: 'c', i: found.focus });
    found.edges.forEach(i => highlight.push({ k: 'e', i }));
    if (basis) {
        if (!highlight.some(x => x.k === basis.mark.k && x.i === basis.mark.i)) highlight.unshift(basis.mark);
        const rest = found.rule === 'cell-forced' && basis.cells.includes(found.focus) ? '通せる辺が2本しかないので、2本とも線です' : 'すると、ここに線が入ります';
        const note = crossNote(crosses, [...crosses.keys()]);
        return { input: inputOf(found.edges, LINE), cells: [...highlight, ...note.cells], message: `${basis.text}。${rest}${note.text}` };
    }
    const reasonName = found.reason !== undefined ? REASON_NAMES[found.reason] : undefined;
    const note = crossNote(crosses, edgesBehind(model, s, found, reasonName));
    return { input: inputOf(found.edges, LINE), cells: [...highlight, ...note.cells], message: MESSAGES[found.rule]({ ...found, reasonName }) + note.text };
}

const lineHint = (edge, message, crosses = new Map()) => {
    const note = crossNote(crosses, [...crosses.keys()]);
    return { input: inputOf([edge], LINE), cells: [{ k: 'e', i: edge }, ...note.cells], message: message + note.text };
};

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
        '輪は、どの国もちょうど1回だけ通ります。国に入って出たら、同じ国には戻れません（通らない国があってもいけません）。',
        '国の数字は、輪がその国で通るマスの数です。数字のない国は、何マス通ってもかまいません。',
        '太い線をはさんで縦横にとなり合う2マスが、両方とも輪の通らないマスになってはいけません（同じ国の中なら、となり合ってもかまいません）。'
    ],
    controls: '下の「線」「×」で付けるものを選びます。マスからマスへなぞると、通った辺に印が付きます（となり合うマスの間を押してもかまいません。同じ印を押すと消えます）。「×」は、線を引かないとわかった辺のメモです。「×」を選んでマスの真ん中を押すと、そのマスの空いている辺にまとめて × が付きます（もう一度押すと消えます）。',
    controlsShort: '下で「線」「×」を選び、なぞる',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：線が決まる1回）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 5,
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

    // input：{ edges, value, v（問題の決まりと作り方の版） }
    // 保存の続きは、記録した入力を、シードから作り直した問題に当てて再生する。前の版（別の決まりの別の問題）の入力は当てない。
    // 当たらない入力があると再生は失敗になり、その遊びかけは開かれずに退避される（記録には触らない）
    applyInput(puzzle, state, input) {
        if (!input || typeof input !== 'object' || !validPuzzle(puzzle) || !validState(puzzle, state)) return state;
        if (input.v !== GENERATOR_VERSION) return state;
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
    //   again：境を越える線が3本以上ある（2回以上通る）国　short：通ったマスが、数字より少ない国　room：通らない国（index は国の番号）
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
            if (crossings(model, r, edge => lines[edge]) > 2) errors.push({ kind: 'again', index: r });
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
                found.rooms.forEach(r => add(found.roomKinds?.[r] ?? (found.rule === 'again' ? 'again' : 'room'), r));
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

        // 線を引く手だけを示す。× が決まる段階は、× を付けたものとして先へ進め、どの決まりで × になったかを覚える
        const solver = toSolver(puzzle, state);
        const crosses = new Map();
        let basis = null;
        const budget = { left: DEEP_BUDGET };
        for (let guard = 0; guard <= geo.edgeCount + geo.cellCount; guard++) {
            const found = findDeduction(model, solver);
            if (found?.contradiction) break;
            if (found) {
                if (found.value === 1) return hintOf(model, solver, found, crosses, basis);
                applyFound(solver, found);
                found.edges.forEach(edge => crosses.set(edge, found.rule));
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
                if (forced.value === 1) return lineHint(forced.edge, `ここを × にすると、先で${forced.reason}。線が入ります`, crosses);
                solver.e[forced.edge] = 0;
                crosses.set(forced.edge, 'trial');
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
            if (deep.value === 1) return lineHint(deep.edge, `ここを × にして何手か進めると、${deep.reason}。線が入ります`, crosses);
            solver.e[deep.edge] = 0;
            crosses.set(deep.edge, 'trial');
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
