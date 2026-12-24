// games/numberlink からコピーしたファイル。ここでは直さず、games/numberlink で直してから同期する
/**
 * ナンバーリンク
 * 問題・状態・入力の形は logic.js の先頭。すべてのマスを通るルールで、解が1つの問題だけを作る
 * ヒントは、まちがった線を直すか、理屈で決まる手（マスと行き先、理由）を示す。どちらもなければ、まだの数字の線を1本示す
 * ヒントの input は、どの場合も答えの線を1本引く（CPU の手数は、線の数で決まる）
 */

import { generate, countSolutions, endGrid, forcedMove, isAdjacent, layPath, graphOf, toNodes, turnsOnBridge, variantSeed, variantOfSeed, SIZES } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const solutionCache = new Map();
function solutionPaths(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1).paths);
    }
    return solutionCache.get(key);
}

// 線を、問題のルールに合う所まで切りそろえる（片方の数字から始まり、となりへ進み、ほかの数字と同じマスを通らない）
function trimPath(puzzle, pair, cells, owners) {
    const [a, b] = puzzle.ends[pair];
    if (!Array.isArray(cells) || !cells.length || (cells[0] !== a && cells[0] !== b)) return [];
    const size = puzzle.width * puzzle.height;
    const goal = cells[0] === a ? b : a;
    const path = [cells[0]];
    const seen = new Set(path);
    for (let i = 1; i < cells.length; i++) {
        const cell = cells[i];
        if (!Number.isInteger(cell) || cell < 0 || cell >= size || seen.has(cell)) break;
        if (!isAdjacent(puzzle.width, path[path.length - 1], cell) || turnsOnBridge(puzzle, path, cell)) break;
        if (owners[cell] >= 0 && owners[cell] !== pair) break;
        if (owners[cell] === pair && cell !== goal) break;
        path.push(cell);
        seen.add(cell);
        if (cell === goal) break;
    }
    return path.length > 1 ? path : [];
}

const validState = (puzzle, state) => Array.isArray(state?.paths) && state.paths.length === puzzle.ends.length
    && state.paths.every(path => Array.isArray(path) && path.every(Number.isInteger));

// 線がつながっているか（両方の数字を結んでいる）
const connected = (puzzle, pair, path) => {
    const [a, b] = puzzle.ends[pair];
    return path.length >= 2 && ((path[0] === a && path[path.length - 1] === b) || (path[0] === b && path[path.length - 1] === a));
};

// 答えの線と同じ向き（state の線と同じ数字から始まる向き）にそろえる
const oriented = (answer, start) => (answer[0] === start ? answer : answer.slice().reverse());

const numberlink = {
    id: 'numberlink',
    name: 'ナンバーリンク',
    rules: [
        '同じ数字どうしを、たて・よこの線でつなぎましょう。',
        '線は交わったり、枝分かれしたりできません。数字のマスは線の端で、通り抜けられません。',
        'すべてのマスに線を通すと完成です。',
        '「盤」で「橋」を選ぶと、橋のマス（両わきに欄干があるマス）ができます。橋では、たての線とよこの線が1本ずつ、まっすぐ通って交差します。橋の上では曲がれず、1本の線が同じ橋を2回通ることもできません。'
    ],
    controls: '数字から指でなぞって線を引きます。線の途中からなぞると、そこから引き直せます。反対の数字から引いて、途中の線に届くと1本につながります。数字を押すと、その線を消します。',
    controlsShort: '数字から指でなぞって線を引く',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：線1本）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 13,
    variants: {
        label: '盤',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'bridge', label: '橋' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, paths } = countSolutions(puzzle, limit);
        return { count, solution: paths ? { paths } : null };
    },

    initialState: (puzzle) => ({ paths: puzzle.ends.map(() => []) }),

    applyInput(puzzle, state, input) {
        if (!input || !Number.isInteger(input.pair) || input.pair < 0 || input.pair >= puzzle.ends.length) return state;
        const owners = endGrid(puzzle);
        let path = [];
        if (input.type === 'path') path = trimPath(puzzle, input.pair, input.cells, owners);
        else if (input.type !== 'clear') return state;
        const before = state.paths[input.pair];
        if (before.length === path.length && before.every((cell, i) => cell === path[i])) return state;
        return { paths: layPath(state.paths, input.pair, path, puzzle) };
    },

    // 解けたか（すべての数字がつながり、すべてのマスを通っている）と、ルールに合わない線の番号
    check(puzzle, state) {
        if (!validState(puzzle, state)) return { solved: false, errors: [] };
        const size = puzzle.width * puzzle.height;
        const owners = endGrid(puzzle);
        const used = new Int8Array(graphOf(puzzle).nodes).fill(-1); // 橋は、たてとよこの2回ぶん
        const errors = [];
        let solved = true;
        state.paths.forEach((path, pair) => {
            if (!path.length) {
                solved = false;
                return;
            }
            const trimmed = trimPath(puzzle, pair, path, owners);
            const nodes = toNodes(puzzle, path);
            const overlaps = nodes.some(node => used[node] >= 0);
            if (trimmed.length !== path.length || overlaps) errors.push(pair);
            nodes.forEach(node => { if (node >= 0 && node < used.length && (node < size || puzzle.bridges)) used[node] = pair; });
            if (!connected(puzzle, pair, path)) solved = false;
        });
        if (errors.length || used.includes(-1)) solved = false;
        return { solved, errors };
    },

    // 次の一手：答えとちがう線があれば正しく引き直す。なければ理屈で決まる手を示し、それもなければ、まだつながっていない線のうち、いちばん短いものを示す
    hint(puzzle, state) {
        if (!validState(puzzle, state) || numberlink.check(puzzle, state).solved) return null;
        const answer = solutionPaths(puzzle);
        const show = (pair, start, message) => {
            const cells = oriented(answer[pair], start);
            return { input: { type: 'path', pair, cells }, cells, message };
        };
        for (let pair = 0; pair < answer.length; pair++) {
            const path = state.paths[pair];
            if (!path.length) continue;
            const right = oriented(answer[pair], path[0]);
            if (path.some((cell, i) => cell !== right[i])) return show(pair, path[0], `${pair + 1} の線がちがいます。こうつながります`);
        }
        const move = forcedMove(puzzle, state.paths);
        if (move) {
            const { cell, others, kind } = move;
            // 橋のマスは2本が通るので、となりのマスから線を決める
            const probe = puzzle.bridges?.includes(cell) ? others[0] : cell;
            const pair = answer.findIndex(path => path.includes(probe));
            const message = {
                number: `${pair + 1} から線が出られる先は、1つだけです`,
                tip: `${pair + 1} の線の先は、行ける所が1つだけです`,
                empty: 'このマスは行き先が2つだけなので、線はこう通ります'
            }[kind];
            const cells = others.length > 1 ? [others[0], cell, others[1]] : [cell, others[0]];
            return { ...show(pair, state.paths[pair][0] ?? answer[pair][0], message), cells };
        }
        const open = answer.map((path, pair) => pair).filter(pair => !connected(puzzle, pair, state.paths[pair]));
        if (!open.length) return null;
        open.sort((x, y) => answer[x].length - answer[y].length || x - y);
        const pair = open[0];
        return { ...show(pair, state.paths[pair][0] ?? answer[pair][0], `${pair + 1} の線は、こうつながります`), answerOnly: true };
    },

    // 試験用：でたらめな1手（どれかの数字から、でたらめに数マス進む線）
    randomInput(puzzle, state, random) {
        const pair = randomInt(random, puzzle.ends.length);
        if (random() < 0.15) return { type: 'clear', pair };
        const start = puzzle.ends[pair][randomInt(random, 2)];
        const cells = [start];
        const w = puzzle.width;
        for (let i = 0, n = 1 + randomInt(random, 6); i < n; i++) {
            const last = cells[cells.length - 1];
            const options = [last - w, last + w, last % w ? last - 1 : -1, (last + 1) % w ? last + 1 : -1]
                .filter(cell => cell >= 0 && cell < w * puzzle.height);
            cells.push(options[randomInt(random, options.length)]);
        }
        return { type: 'path', pair, cells };
    },

    render
};

export default numberlink;
