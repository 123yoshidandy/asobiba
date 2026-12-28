/**
 * 色水そろえ
 * びんの色水を移しかえて、1本を1色にそろえる。問題・状態・入力の形は logic.js の先頭
 * 問題はシードから作り、解き手（logic.js の solveTubes）で最短の手数を求めて、難しさに合うものを選ぶ
 * 解は何通りもあるので、solve の count は「解ける」か（1 か 0）。check は「全部のびんがそろったか」で判定する
 */

import { CAPACITY, validPuzzle, playedState, applyMove, isDone, pourCount, solveTubes, nextMove, encodeMoves, variantSeed, variantOfSeed } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { createRandom, randomInt, shuffle } from '../../random.js';

const EMPTY = 2;
// colors：色の数、min・max：最短の手数の範囲
const LEVELS = {
    easy: { colors: 4, min: 7, max: 11 },
    normal: { colors: 6, min: 13, max: 17 },
    hard: { colors: 8, min: 20, max: 30 }
};
const TRIES = 30;

function deal(random, colors) {
    const units = [];
    for (let c = 0; c < colors; c++) units.push(...Array(CAPACITY).fill(String.fromCharCode(97 + c)));
    const mixed = shuffle(units, random);
    const tubes = Array.from({ length: colors }, (_, i) => mixed.slice(i * CAPACITY, (i + 1) * CAPACITY).join(''));
    return [...tubes, ...Array(EMPTY).fill('')];
}

const waterSort = {
    id: 'water-sort',
    name: '色水そろえ',
    rules: [
        'びんの色水を移しかえて、1本のびんに1つの色だけがそろうようにするパズルです。1本に入るのは4杯までです。',
        '移せるのは、びんのいちばん上の色水です。同じ色が続いていれば、まとめて移ります。',
        '移す先は、空のびんか、いちばん上が同じ色のびんだけです。移す先に入りきらない分は、元のびんに残ります。',
        '色のついたびんが全部そろえばクリアです。行きづまったら、「待った」で何度でも戻せます。移せる手がなくなると、盤の下で知らせます。同じ問題は、少ない手でそろえるほど良い記録です。',
        'タイトル画面の「色」で「下が？」を選ぶと、下の色は「？」で見えません。上の色を移して、いちばん上に出てきたときに分かります。一度見えた色は、戻しても見えたままです。'
    ],
    controls: '移したいびんを押してから、移す先のびんを押します。選んだびんをもう一度押すと、選ぶのをやめます。',
    controlsShort: '元のびん→先のびんの順に押す',
    retry: true,
    answerNote: 'どの問題も必ず解けます。解き方は、何通りもあることがあります。',
    difficulties: Object.fromEntries(Object.entries(LEVELS).map(([id, l]) => [id, `${l.colors}色・最短${l.min}手ほどから`])),
    // CPU が1手にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2,
    examples,

    variants: {
        label: '色',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'hidden', label: '下が？' }],
        seed: variantSeed,
        of: variantOfSeed
    },

    records: {
        storageKey: 'best',
        key: (puzzle) => puzzle.tubes.join('.') + (puzzle.variant ? `@${puzzle.variant}` : ''),
        metrics: [{ id: 'moves', label: '手数' }],
        measure(puzzle, state) {
            const now = playedState(puzzle, state);
            return now ? [now.count] : [];
        }
    },

    generate(seed, difficulty) {
        const level = LEVELS[difficulty] ?? LEVELS.normal;
        const random = createRandom(seed);
        let best = null;
        let gap = Infinity;
        for (let i = 0; i < TRIES; i++) {
            const tubes = deal(random, level.colors);
            const result = solveTubes(tubes, 60000);
            if (result.status !== 'solved') continue;
            const n = result.moves.length;
            const off = Math.max(level.min - n, n - level.max, 0);
            if (off < gap) { best = { tubes, best: n }; gap = off; }
            if (off === 0) break;
        }
        return best && variantOfSeed(seed) === 'hidden' ? { ...best, variant: 'hidden' } : best;
    },

    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const result = solveTubes(puzzle.tubes);
        if (result.status !== 'solved') return { count: 0, solution: null };
        return { count: 1, solution: { moves: encodeMoves(result.moves) } };
    },

    initialState: () => ({ moves: '' }),
    applyInput: applyMove,

    check(puzzle, state) {
        const now = playedState(puzzle, state);
        return { solved: Boolean(now) && isDone(now.tubes), errors: [] };
    },

    // 次の一手：今の盤から最短でそろえる手順の、最初の1手。解けなくなった盤では、1手戻す
    hint(puzzle, state) {
        const now = playedState(puzzle, state);
        if (!now || isDone(now.tubes)) return null;
        const result = nextMove(now.tubes);
        if (result.status === 'solved') {
            const [from, to] = result.move;
            return { input: { from, to }, cells: [from, to], message: `左上から${from + 1}本目を、${to + 1}本目へ移します。あと ${result.left} 手でそろいます` };
        }
        if (!state.moves) return null;
        const reason = result.status === 'dead' ? 'ここからは、そろえられません' : 'ここからそろえる道は、見つかりません';
        return { input: { back: true }, cells: [], message: `${reason}。「待った」で戻りましょう` };
    },

    // 試験用：でたらめな1手（移せるびんがなければ、1手戻す）
    randomInput(puzzle, state, random) {
        const now = playedState(puzzle, state);
        const open = [];
        now?.tubes.forEach((_, from) => now.tubes.forEach((__, to) => { if (pourCount(now.tubes, from, to)) open.push({ from, to }); }));
        return open.length ? open[randomInt(random, open.length)] : { back: true };
    },

    render
};

export default waterSort;
