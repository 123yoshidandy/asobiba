/**
 * 水道管つなぎ
 * 問題・状態・入力の形は logic.js の先頭。解が1つの問題だけを作る
 */

import { generate, solveTiles, deductionOrder, flow, masksOf, rotate, neighbor, SIZES } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const cache = new Map();
function answerOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!cache.has(key)) {
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        const masks = solveTiles(puzzle, { limit: 1, nodeLimit: 100000 }).solutions[0];
        cache.set(key, { masks, order: deductionOrder(puzzle) });
    }
    return cache.get(key);
}

const validState = (puzzle, state) => Array.isArray(state?.cells) && state.cells.length === puzzle.tiles.length
    && state.cells.every(n => Number.isInteger(n) && n >= 0 && n < 4);

const rotationFor = (tile, mask) => [0, 1, 2, 3].find(n => rotate(tile, n) === mask);

const waterPipes = {
    id: 'water-pipes',
    name: '水道管つなぎ',
    rules: [
        'マスを回して管をつなぎ、水源の水をすべてのマスに届けましょう。',
        '管の口は、となりの管の口と合わせます。壁やふさがった側に向いた口からは、水が漏れます（しずくの印）。'
    ],
    controls: 'マスを押すと、右に 90 度回ります。水の通った管は青くなり、漏れている所にはしずくが出ます。',
    controlsShort: 'マスを押して回し、水を通す',
    hintTarget: '向きの決まるマス',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：1マス）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3,
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { solutions } = solveTiles(puzzle, { limit, nodeLimit: 100000 });
        const solution = solutions[0] ? { cells: puzzle.tiles.map((tile, i) => rotationFor(tile, solutions[0][i])) } : null;
        return { count: solutions.length, solution };
    },

    initialState: (puzzle) => ({ cells: puzzle.tiles.map(() => 0) }),

    applyInput(puzzle, state, input) {
        const cell = input?.cell;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.tiles.length) return state;
        let rotation;
        if (input.type === 'rotate') rotation = (state.cells[cell] + 1) % 4;
        else if (input.type === 'set' && [0, 1, 2, 3].includes(input.rotation)) rotation = input.rotation;
        else return state;
        if (rotation === state.cells[cell]) return state;
        const cells = state.cells.slice();
        cells[cell] = rotation;
        return { cells };
    },

    // errors は、水が漏れているマス
    check(puzzle, state) {
        if (!validState(puzzle, state)) return { solved: false, errors: [] };
        const masks = masksOf(puzzle, state.cells);
        const { wet, leaks } = flow(puzzle, masks);
        const errors = [...new Set(leaks.map(([cell]) => cell))];
        return { solved: !errors.length && wet.every(Boolean), errors };
    },

    // 次の一手：まわりから決まる順に見て、まだ答えの向きでないマスを直す
    hint(puzzle, state) {
        if (!validState(puzzle, state) || waterPipes.check(puzzle, state).solved) return null;
        const { masks, order } = answerOf(puzzle);
        const now = masksOf(puzzle, state.cells);
        const wrong = (cell) => now[cell] !== masks[cell];
        const forced = order.find(wrong);
        const cell = forced ?? now.findIndex((_, i) => wrong(i));
        if (cell === undefined || cell < 0) return null;
        const edge = [1, 2, 4, 8].some(bit => neighbor(puzzle.width, puzzle.height, cell, bit) < 0);
        return {
            input: { type: 'set', cell, rotation: rotationFor(puzzle.tiles[cell], masks[cell]) },
            cells: [cell],
            message: forced === undefined ? 'このマスは、この向きです'
                : edge ? '口を壁に向けず、となりと合わせると、この向きに決まります' : 'まわりのマスと口を合わせると、この向きに決まります',
            ...(forced === undefined ? { answerOnly: true } : {})
        };
    },

    // 試験用：どれか1マスを回す
    randomInput: (puzzle, state, random) => ({ type: 'rotate', cell: randomInt(random, puzzle.tiles.length) }),

    render
};

export default waterPipes;
