/**
 * 車の出口あけ
 * 6×6 の駐車場で、車を前後にすべらせて、赤い車を右の出口へ出す。問題・状態・入力の形は logic.js の先頭
 * 問題はシードから作る：車をでたらめに置き、行き来できる盤を全部調べて、最短の手数が難しさに合う盤を問題にする
 * 解は何通りもあるので、solve の count は「出せる」か（1 か 0）
 */

import { SIZE, EXIT_ROW, validPuzzle, playedState, applyMove, reachable, carCells, isDone, explore, solveFrom, startPositions, nextMove, encodeMoves } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { createRandom, randomInt } from '../../random.js';

// cars：赤い車のほかの台数の範囲、min・max：最短の手数の範囲
const LEVELS = {
    easy: { cars: [5, 8], min: 4, max: 8 },
    normal: { cars: [8, 11], min: 10, max: 16 },
    hard: { cars: [10, 12], min: 17, max: 40 }
};
const TRIES = 500;
const STATE_LIMIT = 12000; // 1回に調べる盤の数の上限
const between = (random, [low, high]) => low + randomInt(random, high - low + 1);

// 車を重ならないように置く。3段目の横の車は置かない（赤い車の前をふさいだまま動けなくなる）
function park(random, count) {
    const cars = [[EXIT_ROW, randomInt(random, 2), 2, 0]];
    const used = new Set(carCells(cars[0], cars[0][1]));
    for (let i = 0; i < 200 && cars.length <= count; i++) {
        const v = randomInt(random, 2);
        const len = random() < 0.25 ? 3 : 2;
        const r = randomInt(random, v ? SIZE - len + 1 : SIZE);
        const c = randomInt(random, v ? SIZE : SIZE - len + 1);
        if (!v && r === EXIT_ROW) continue;
        const car = [r, c, len, v];
        const cells = carCells(car, v ? r : c);
        if (cells.some(cell => used.has(cell))) continue;
        cells.forEach(cell => used.add(cell));
        cars.push(car);
    }
    return cars;
}

const moved = (cars, positions) => cars.map(([r, c, len, v], i) => (v ? [positions[i], c, len, v] : [r, positions[i], len, v]));

const DIRECTIONS = [['左', '右'], ['上', '下']];

const carEscape = {
    id: 'car-escape',
    name: '車の出口あけ',
    rules: [
        '駐車場の車をすべらせて、赤い車（星の印）を右の出口から出すパズルです。',
        '横向きの車は左右に、縦向きの車は上下にだけ動きます。向きは変えられず、ほかの車を飛びこえることもできません。',
        '1台を動かすと、何マス動かしても1手です。',
        '赤い車が出口（右のはし）に着けばクリアです。「待った」で何度でも戻せます。同じ問題は、少ない手で出すほど良い記録です。'
    ],
    controls: '車を指でなぞって動かします。車を押して選び、空いているマスを押しても動かせます。',
    controlsShort: '車をなぞって動かす',
    hintTarget: '次に動かす車と、その行き先',
    retry: true,
    answerNote: 'どの問題も必ず解けます。解き方は、何通りもあることがあります。',
    difficulties: { easy: '最短4手ほどから', normal: '最短10手ほどから', hard: '最短17手ほどから' },
    cpuSecondsPerStep: 2.5,
    examples,

    records: {
        storageKey: 'best',
        key: (puzzle) => puzzle.cars.map(car => car.join('')).join('.'),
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
        for (let i = 0; i < TRIES && gap > 0; i++) {
            const cars = park(random, between(random, level.cars));
            const found = explore(cars, STATE_LIMIT);
            if (!found) continue;
            const { positions, dist } = found;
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
            best = { cars: moved(cars, positions[at]), best: dist[at] };
            gap = off;
        }
        return best;
    },

    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const result = solveFrom(puzzle.cars, startPositions(puzzle.cars));
        if (result.status !== 'solved') return { count: 0, solution: null };
        return { count: 1, solution: { moves: encodeMoves(result.moves) } };
    },

    initialState: () => ({ moves: '' }),
    applyInput: applyMove,

    check(puzzle, state) {
        const now = playedState(puzzle, state);
        return { solved: Boolean(now) && isDone(now.positions), errors: [] };
    },

    // 次の一手：今の盤から最短で出す手順の、最初の1手
    hint(puzzle, state) {
        const now = playedState(puzzle, state);
        if (!now || isDone(now.positions)) return null;
        const step = nextMove(puzzle.cars, now.positions);
        if (!step) return null;
        const car = puzzle.cars[step.car];
        const from = now.positions[step.car];
        const dir = DIRECTIONS[car[3]][step.to > from ? 1 : 0];
        const name = step.car === 0 ? '赤い車' : '光っている車';
        return {
            input: { car: step.car, to: step.to },
            cells: [...new Set([...carCells(car, from), ...carCells(car, step.to)])],
            message: `${name}を${dir}へ${Math.abs(step.to - from)}マス動かします。あと ${step.left} 手で出せます`
        };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const now = playedState(puzzle, state);
        const open = [];
        if (now) puzzle.cars.forEach((_, car) => reachable(puzzle.cars, now.positions, car).forEach(to => open.push({ car, to })));
        return open.length ? open[randomInt(random, open.length)] : { car: 0, to: 0 };
    },

    render
};

export default carEscape;
