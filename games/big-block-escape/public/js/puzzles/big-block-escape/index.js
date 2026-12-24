/**
 * 大駒の脱出
 * 大きさの違う駒をすべらせて、大駒を下の出口へ出す。問題・状態・入力の形は logic.js の先頭
 * 問題はシードから作る：駒をでたらめに置き、行き来できる盤を全部調べて、最短の手数が難しさに合う盤を問題にする
 * 盤の種類（variants）の「名作の並び」は、昔から知られる並び（手数は logic.js の解き手で確かめた値）
 * 解は何通りもあるので、solve の count は「出せる」か（1 か 0）
 */

import {
    WIDTH, HEIGHT, parseRows, validPuzzle, playedState, applyMove, reachable, cellsOf, isDone,
    explore, solveFrom, rowsOf, nextMove, encodeMoves
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { createRandom, randomInt, shuffle } from '../../random.js';

// long：縦と横の駒の数の範囲、empty：空きマスの数、min・max：最短の手数の範囲
const LEVELS = {
    easy: { long: [4, 5], empty: [2, 2], min: 8, max: 20, direct: true },
    normal: { long: [4, 5], empty: [2, 2], min: 24, max: 45 },
    hard: { long: [4, 5], empty: [2, 2], min: 46, max: 120 }
};
const TRIES = 300;
const STATE_LIMIT = 30000;
const between = (random, [low, high]) => low + randomInt(random, high - low + 1);

// 名作の並び（難しさごと）
export const CLASSIC = {
    easy: [{ name: '齊頭並進', best: 60, rows: ['VBBV', 'VBBV', 'SSSS', 'VHHV', 'V..V'] }],
    normal: [{ name: '指揮若定', best: 70, rows: ['VBBV', 'VBBV', 'SHHS', 'VSSV', 'V..V'] }],
    hard: [
        { name: '横刀立馬', best: 81, rows: ['VBBV', 'VBBV', 'VHHV', 'VSSV', 'S..S'] },
        { name: '兵分三路', best: 72, rows: ['SBBS', 'VBBV', 'VHHV', 'VSSV', 'V..V'] }
    ]
};
// 名作の並びの問題のシードは、ここから上
const CLASSIC_BASE = 2 ** 32;
const isClassic = (seed) => Number(seed) >= CLASSIC_BASE;
const classicOf = (seed, difficulty) => {
    const list = CLASSIC[difficulty] ?? CLASSIC.normal;
    return list[Math.trunc(Number(seed) - CLASSIC_BASE) % list.length];
};

// 駒を重ならないように置く。大駒は、出口の上ではない所に置く
function arrange(random, level) {
    const longs = between(random, level.long);
    const singles = WIDTH * HEIGHT - 4 - 2 * longs - between(random, level.empty);
    const types = ['B', ...Array.from({ length: longs }, () => (random() < 0.7 ? 'V' : 'H')), ...Array(Math.max(0, singles)).fill('S')];
    const used = new Array(WIDTH * HEIGHT).fill(false);
    const positions = [];
    for (const type of types) {
        const anchors = [];
        for (let at = 0; at < WIDTH * HEIGHT; at++) {
            const cells = cellsOf(type, at);
            const fits = (at % WIDTH) + (type === 'B' || type === 'H' ? 2 : 1) <= WIDTH && cells.every(c => c < WIDTH * HEIGHT && !used[c]);
            if (fits && (type !== 'B' || at < 2 * WIDTH)) anchors.push(at);
        }
        if (!anchors.length) return null;
        const at = anchors[randomInt(random, anchors.length)];
        cellsOf(type, at).forEach(c => { used[c] = true; });
        positions.push(at);
    }
    return { types: shuffle(types.map((_, i) => i), random).map(i => ({ type: types[i], at: positions[i] })) };
}

const bigBlockEscape = {
    id: 'big-block-escape',
    name: '大駒の脱出',
    rules: [
        '大きさの違う駒をすべらせて、いちばん大きな駒（星の印）を、下の辺の真ん中の出口へ運ぶパズルです。',
        '駒は、空いているマスへだけ動きます。回したり、持ち上げて飛びこえたりはできません。',
        '1枚の駒を続けて動かせば、途中で曲がっても、何マス動かしても1手です。',
        '大駒が出口（下の真ん中の2マス）に着けばクリアです。「待った」で何度でも戻せます。同じ問題は、少ない手で出すほど良い記録です。',
        'タイトルの「並び」で「名作」を選ぶと、昔から知られる並びで遊べます（やさしい：齊頭並進 60手、ふつう：指揮若定 70手、むずかしい：横刀立馬 81手・兵分三路 72手）。名作は、手ごたえがずっと大きくなります。'
    ],
    controls: '駒を指でなぞって動かします。駒を押して選び、行き先のマスを押しても動かせます。',
    controlsShort: '駒をなぞるか、駒→行き先を押す',
    hintTarget: '次に動かす駒と、その行き先',
    retry: true,
    answerNote: 'どの問題も必ず解けます。解き方は、何通りもあることがあります。',
    difficulties: { easy: '最短8手ほどから', normal: '最短24手ほどから', hard: '最短46手ほどから' },
    cpuSecondsPerStep: 2,
    examples,

    records: {
        storageKey: 'best',
        key: (puzzle) => puzzle.rows.join('.'),
        metrics: [{ id: 'moves', label: '手数' }],
        measure(puzzle, state) {
            const now = playedState(puzzle, state);
            return now ? [now.count] : [];
        }
    },

    variants: {
        label: '並び',
        options: [{ id: 'made', label: '毎回作る' }, { id: 'classic', label: '名作' }],
        seed: (id, seed) => (id === 'classic' ? CLASSIC_BASE + seed : seed),
        of: (seed) => (isClassic(seed) ? 'classic' : 'made')
    },

    // 名作は数が少ないので、同じ並びが続かないように puzzle-kit が選び直すのに使う
    problemKey: (seed, difficulty) => (isClassic(seed) ? classicOf(seed, difficulty).name : String(seed)),

    generate(seed, difficulty) {
        if (isClassic(seed)) {
            const { name, best, rows } = classicOf(seed, difficulty);
            return { rows: rows.slice(), best, name };
        }
        const level = LEVELS[difficulty] ?? LEVELS.normal;
        const random = createRandom(seed);
        let best = null;
        let gap = Infinity;
        for (let i = 0; i < TRIES && gap > 0; i++) {
            const set = arrange(random, level);
            if (!set) continue;
            const types = set.types.map(p => p.type);
            // やさしいは手数が短いので、行き来できる盤を全部は調べず、置いた並びから出口まで探す
            if (level.direct) {
                const at = set.types.map(p => p.at);
                const result = solveFrom(types, at, 6000);
                const n = result.moves?.length;
                if (n >= level.min && n <= level.max) {
                    best = { rows: rowsOf(types, at), best: n };
                    gap = 0;
                }
                continue;
            }
            const found = explore(types, set.types.map(p => p.at), STATE_LIMIT);
            if (!found) continue;
            const { positionsAt, dist } = found;
            const fit = [];
            let longest = 0;
            dist.forEach((d, k) => {
                if (d >= level.min && d <= level.max) fit.push(k);
                if (d > dist[longest]) longest = k;
            });
            const off = fit.length ? 0 : Math.max(level.min - dist[longest], 0);
            if (off >= gap || dist[longest] <= 0) continue;
            // 近い手数の盤ほど数が多いので、まず手数を選んでから、その手数の盤を選ぶ
            let at = longest;
            if (fit.length) {
                const steps = [...new Set(fit.map(k => dist[k]))];
                const wanted = steps[randomInt(random, steps.length)];
                const same = fit.filter(k => dist[k] === wanted);
                at = same[randomInt(random, same.length)];
            }
            best = { rows: rowsOf(types, positionsAt(at)), best: dist[at] };
            gap = off;
        }
        // 作れなかったとき（まず起きない）は、解ける決まった並び
        return best ?? { rows: ['SBBS', 'SBBS', 'HHHH', 'HHHH', 'S..S'], best: 32 };
    },

    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const pieces = parseRows(puzzle.rows);
        const result = solveFrom(pieces.map(p => p.type), pieces.map(p => p.at));
        if (result.status !== 'solved') return { count: 0, solution: null };
        return { count: 1, solution: { moves: encodeMoves(result.moves) } };
    },

    initialState: () => ({ moves: '' }),
    applyInput: applyMove,

    check(puzzle, state) {
        const now = playedState(puzzle, state);
        return { solved: Boolean(now) && isDone(now.types, now.positions), errors: [] };
    },

    // 次の一手：今の盤から最短で出す手順の、最初の1手
    hint(puzzle, state) {
        const now = playedState(puzzle, state);
        if (!now || isDone(now.types, now.positions)) return null;
        const step = nextMove(now.types, now.positions);
        if (!step) return null;
        const type = now.types[step.piece];
        return {
            input: { piece: step.piece, to: step.to },
            cells: [...new Set([...cellsOf(type, now.positions[step.piece]), ...cellsOf(type, step.to)])],
            message: `光っている駒を、光っている場所へ動かします。あと ${step.left} 手で出せます`
        };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const now = playedState(puzzle, state);
        const open = [];
        now?.types.forEach((_, piece) => reachable(now.types, now.positions, piece).forEach(to => open.push({ piece, to })));
        return open.length ? open[randomInt(random, open.length)] : { piece: 0, to: 0 };
    },

    render
};

export default bigBlockEscape;
