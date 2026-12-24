/**
 * 一筆書き
 * 問題・状態・入力の形は logic.js の先頭。解は何通りもあるので、solve の count は「引けるか」の意味
 */

import { generate, trimPath, restEdges, completable, startNode, safeStep, findTrail, edgeKey, edgeSet, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validState = (state) => Array.isArray(state?.paths) && state.paths.length === 1
    && Array.isArray(state.paths[0]) && state.paths[0].every(Number.isInteger);

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

const oneStroke = {
    id: 'one-stroke',
    name: '一筆書き',
    rules: [
        'ペンを紙から離さずに、すべての線を1回ずつなぞりましょう。',
        '同じ線は2回通れません。点は何回通ってもかまいません。',
        '奇数本の線が出ている点が2つあるときは、その一方から始めると引き切れます。'
    ],
    controls: '始める点を押して、線に沿ってとなりの点へなぞります。となりの点を1つずつ押しても引けます。なぞって1つ前の点に戻ると、その線を消します。指を離したあとは、線の先（丸い輪）から続けます。',
    controlsShort: '点から線をなぞる（となりを押しても可）',
    answerNote: '引き方は何通りもあります。',
    hintTarget: '次に進む点',
    difficulties: { easy: `点 ${SPECS.easy.size}×${SPECS.easy.size}`, normal: `点 ${SPECS.normal.size}×${SPECS.normal.size}`, hard: `点 ${SPECS.hard.size}×${SPECS.hard.size}` },
    // CPU が1手（ヒント1つ分：線1本）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3,
    examples,

    generate,

    solve(puzzle) {
        const trail = findTrail(puzzle);
        return { count: trail ? 1 : 0, solution: trail ? { paths: [trail] } : null };
    },

    initialState: () => ({ paths: [[]] }),

    applyInput(puzzle, state, input) {
        if (input?.type !== 'path' || !Array.isArray(input.cells)) return state;
        const path = trimPath(puzzle, input.cells);
        return same(path, state.paths[0]) ? state : { paths: [path] };
    },

    check(puzzle, state) {
        if (!validState(state)) return { solved: false, errors: [] };
        const path = state.paths[0];
        const valid = trimPath(puzzle, path).length === path.length;
        return { solved: valid && path.length === puzzle.edges.length + 1, errors: valid ? [] : [0] };
    },

    // 次の一手：引き切れるまま1本進む。引き切れなくなっていたら、引き切れる所まで戻す
    hint(puzzle, state) {
        if (!validState(state) || oneStroke.check(puzzle, state).solved) return null;
        const path = trimPath(puzzle, state.paths[0]);
        let keep = path.length;
        while (keep > 0 && !completable(restEdges(puzzle, path.slice(0, keep)), path[keep - 1])) keep--;
        if (keep < path.length) {
            const back = path.slice(0, keep);
            return {
                input: { type: 'path', cells: back },
                cells: back.length ? [back[back.length - 1]] : [],
                message: back.length ? 'このままでは引き切れません。光る点まで戻しましょう' : 'この点からは引き切れません。始める点を変えましょう'
            };
        }
        const base = path.length ? path : [startNode(puzzle)];
        const to = safeStep(puzzle, base);
        const from = base[base.length - 1];
        return {
            input: { type: 'path', cells: [...base, to] },
            cells: [from, to],
            message: path.length ? '残りを分断しないように、こう進みます' : '光る点から始めて、こう進みます'
        };
    },

    // 試験用：でたらめな1手（今の線を少し戻して、でたらめに数本進む）
    randomInput(puzzle, state, random) {
        if (random() < 0.1) return { type: 'path', cells: [] };
        const all = edgeSet(puzzle);
        const path = state.paths[0].slice(0, Math.max(0, state.paths[0].length - randomInt(random, 3)));
        if (!path.length) path.push(puzzle.edges[randomInt(random, puzzle.edges.length)][0]);
        for (let i = 0, n = 1 + randomInt(random, 4); i < n; i++) {
            const at = path[path.length - 1];
            const used = new Set(path.slice(1).map((node, k) => edgeKey(path[k], node)));
            const options = [...all].map(key => key.split('-').map(Number))
                .filter(([a, b]) => (a === at || b === at) && !used.has(edgeKey(a, b)))
                .map(([a, b]) => (a === at ? b : a));
            if (!options.length) break;
            path.push(options[randomInt(random, options.length)]);
        }
        return { type: 'path', cells: path };
    },

    render
};

export default oneStroke;
