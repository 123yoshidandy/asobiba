/**
 * ライツアウトのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ size, lights: [0|1 …] }（size×size の盤。1 が点灯。左上から行ごと。答えは入れない）
 * 状態：{ presses: [0|1 …], moves }（presses は、マスごとに「押した回数が奇数か」。moves は押した回数の合計）
 *       今のライトは、問題のライトに、押したマスと上下左右の反転を重ねたもの（lightsOf）。押す順番は結果に関係しない
 * 入力：{ cell }（押したマスの番号）
 *
 * 盤の種類（問題のシードで決まる。variantSeed）
 *   3段階の明るさ：問題に levels: 3。ライトは 0（消灯）・1（弱い）・2（明るい）で、押すたびに1段ずつ 0→1→2→0 と進む。presses は押した回数を 3 で割った余り。GF(3) で解く
 *   六角の盤：問題に shape: 'hex'。size は1辺のマスの数。上の行から左→右の順に数える。押すと、そのライトと周りの6つが反転する
 *
 * 解き方：押す回数の偶奇は GF(2)（足し算が排他的論理和の体）の連立方程式で決まる。
 *   「マス i を反転する押し方の和 ＝ 今ライトが点いているか」を、マスの数だけ並べて掃き出す
 *   4×4・5×5 は解が複数あるので、押すマスの数が最少のものを答えにする（最少の解が1つの問題だけを作る）
 */

import { randomInt, shuffle, createRandom } from '../../random.js';

export const SIZES = { easy: 4, normal: 5, hard: 6 };

// 難しさごとの作り方。scramble は逆に押す回数の範囲、min は答え（最少手数）の下限
const PLAN = {
    easy: { scramble: [3, 5], min: 3 },
    normal: { scramble: [8, 12], min: 8 },
    hard: { scramble: [16, 20], min: 14 }
};

// マス cell を押すと反転するマス（自分と上下左右）
const neighborsCache = new Map();
export function neighbors(size, cell) {
    const key = size * 1000 + cell;
    if (!neighborsCache.has(key)) {
        const r = Math.floor(cell / size);
        const c = cell % size;
        const list = [cell];
        if (r > 0) list.push(cell - size);
        if (r < size - 1) list.push(cell + size);
        if (c > 0) list.push(cell - 1);
        if (c < size - 1) list.push(cell + 1);
        neighborsCache.set(key, list);
    }
    return neighborsCache.get(key);
}

// ---------- 盤の形 ----------

export const levelsOf = (puzzle) => (puzzle.levels === 3 ? 3 : 2);

// 六角の盤のマスの位置（軸座標 q・r。r は行、真ん中が 0）。上の行から左→右の順
const hexCache = new Map();
export function hexCells(side) {
    if (!hexCache.has(side)) {
        const R = side - 1;
        const cells = [];
        for (let r = -R; r <= R; r++) for (let q = Math.max(-R, -R - r); q <= Math.min(R, R - r); q++) cells.push({ q, r });
        const index = new Map(cells.map((c, i) => [`${c.q},${c.r}`, i]));
        const around = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
        const near = cells.map(({ q, r }) => around.map(([dq, dr]) => index.get(`${q + dq},${r + dr}`)).filter(i => i !== undefined));
        hexCache.set(side, { cells, near });
    }
    return hexCache.get(side);
}

export const cellCount = (puzzle) => (puzzle.shape === 'hex' ? 3 * puzzle.size * (puzzle.size - 1) + 1 : puzzle.size * puzzle.size);
export const affected = (puzzle, cell) => (puzzle.shape === 'hex' ? hexCells(puzzle.size).near[cell] : neighbors(puzzle.size, cell));
// 盤の形。数（size）だけを渡すと、ふつうの盤
const boardOf = (board) => (typeof board === 'number' ? { size: board } : board);

// 押したマス（presses）を当てたあとのライト
export function lightsOf(puzzle, presses) {
    const levels = levelsOf(puzzle);
    const lights = puzzle.lights.slice();
    presses.forEach((pressed, cell) => {
        if (pressed) affected(puzzle, cell).forEach(i => { lights[i] = (lights[i] + pressed) % levels; });
    });
    return lights;
}

// 連立方程式「押す → ライトの変わる段の数が target になる」を、GF(2)・GF(3) で掃き出す。解がなければ null。
// あれば { x0（解の1つ）, basis（何も変えない押し方の一組。解は x0 にこれらの任意の倍数の和を足したもの）}
export function solveLinear(board, target) {
    const puzzle = boardOf(board);
    const p = levelsOf(puzzle);
    const n = cellCount(puzzle);
    const rows = Array.from({ length: n }, (_, i) => {
        const row = new Uint8Array(n + 1);
        affected(puzzle, i).forEach(j => { row[j] = 1; }); // 押して届くかは、どちらから見ても同じ
        row[n] = target[i];
        return row;
    });
    const pivots = [];
    let rank = 0;
    for (let col = 0; col < n && rank < n; col++) {
        let found = -1;
        for (let r = rank; r < n; r++) if (rows[r][col]) { found = r; break; }
        if (found < 0) continue;
        [rows[rank], rows[found]] = [rows[found], rows[rank]];
        // 先頭を 1 にする（3 を法にすると、2 の逆数は 2）
        if (rows[rank][col] === 2) for (let k = col; k <= n; k++) rows[rank][k] = (rows[rank][k] * 2) % p;
        for (let r = 0; r < n; r++) {
            const factor = rows[r][col];
            if (r !== rank && factor) for (let k = col; k <= n; k++) rows[r][k] = (rows[r][k] + (p - factor) * rows[rank][k]) % p;
        }
        pivots.push(col);
        rank++;
    }
    for (let r = rank; r < n; r++) if (rows[r][n]) return null;
    const x0 = new Array(n).fill(0);
    pivots.forEach((col, r) => { x0[col] = rows[r][n]; });
    const basis = [];
    for (let free = 0; free < n; free++) {
        if (pivots.includes(free)) continue;
        const vec = new Array(n).fill(0);
        vec[free] = 1;
        pivots.forEach((col, r) => { vec[col] = (p - rows[r][free]) % p; });
        basis.push(vec);
    }
    return { x0, basis };
}

// 今のライト（lights）をすべて消す、押す回数が最少の押し方。{ presses, weight, count（最少の押し方の数）}。解がなければ null
export function minSolution(board, lights) {
    const puzzle = boardOf(board);
    const p = levelsOf(puzzle);
    const solved = solveLinear(puzzle, lights.map(v => (p - v) % p));
    if (!solved) return null;
    const { x0, basis } = solved;
    let best = null;
    let bestWeight = Infinity;
    let count = 0;
    for (let mask = 0; mask < p ** basis.length; mask++) {
        const x = x0.slice();
        let rest = mask;
        for (const vec of basis) {
            const times = rest % p;
            rest = (rest - times) / p;
            if (times) vec.forEach((v, i) => { x[i] = (x[i] + times * v) % p; });
        }
        const weight = x.reduce((a, b) => a + b, 0);
        if (weight < bestWeight) { best = x; bestWeight = weight; count = 1; } else if (weight === bestWeight) count++;
    }
    return { presses: best, weight: bestWeight, count };
}

// 最初の盤から、最少で何手で全部消せるか
export const minMoves = (puzzle) => minSolution(puzzle, puzzle.lights).weight;

export const isOff = (lights) => lights.every(v => v === 0);

// ---------- 問題を作る ----------

// 盤の種類と、難しさごとの作り方（size は盤の大きさ。六角は1辺のマスの数）
const VARIANT_PLAN = {
    three: {
        easy: { size: 3, scramble: [3, 5], min: 4 },
        normal: { size: 4, scramble: [6, 9], min: 9 },
        hard: { size: 5, scramble: [12, 17], min: 18 }
    },
    hex: {
        easy: { size: 2, scramble: [2, 3], min: 2 },
        normal: { size: 3, scramble: [6, 9], min: 6 },
        hard: { size: 4, scramble: [14, 18], min: 12 }
    }
};
export const VARIANT_SPECS = VARIANT_PLAN;

// 盤の種類はシードの置き場で分ける。ふだんの乱数のシード（2^32 未満）はふつうの盤
const VARIANT_BASE = { three: 2 ** 40, hex: 2 ** 41 };
export const variantSeed = (variant, seed) => (VARIANT_BASE[variant] ?? 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (Number(seed) >= VARIANT_BASE.hex ? 'hex' : Number(seed) >= VARIANT_BASE.three ? 'three' : 'standard');

// 全部消えた盤から、ランダムなマスを逆に押して作る（必ず解ける）。答え（最少手数）が難しさの下限以上で、最少の押し方が1つのものだけを使う
export function generate(seed, difficulty) {
    const variant = variantOfSeed(seed);
    const plans = VARIANT_PLAN[variant];
    const plan = plans ? (plans[difficulty] ?? plans.normal) : (PLAN[difficulty] ?? PLAN.normal);
    const size = plans ? plan.size : (SIZES[difficulty] ?? SIZES.normal);
    const shape = variant === 'three' ? { size, levels: 3 } : variant === 'hex' ? { size, shape: 'hex' } : { size };
    const levels = levelsOf(shape);
    const n = cellCount(shape);
    const random = createRandom(seed);
    const cells = Array.from({ length: n }, (_, i) => i);
    const make = (presses) => ({ ...shape, lights: lightsOf({ ...shape, lights: new Array(n).fill(0) }, presses) });
    for (let attempt = 0; attempt < 500; attempt++) {
        const [low, high] = plan.scramble;
        const count = low + randomInt(random, high - low + 1);
        const presses = new Array(n).fill(0);
        shuffle(cells.slice(), random).slice(0, count).forEach(cell => { presses[cell] = levels === 3 ? 1 + randomInt(random, 2) : 1; });
        const puzzle = make(presses);
        if (isOff(puzzle.lights)) continue;
        const best = minSolution(puzzle, puzzle.lights);
        if (best.count === 1 && best.weight >= plan.min) return puzzle;
    }
    // ここには、ふつう来ない（確かめ用に、押す回数を決めた問題を返す）
    const presses = new Array(n).fill(0);
    presses[0] = 1;
    return make(presses);
}
