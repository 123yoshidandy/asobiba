/**
 * ライツアウトのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ size, lights: [0|1 …] }（size×size の盤。1 が点灯。左上から行ごと。答えは入れない）
 * 状態：{ presses: [0|1 …], moves }（presses は、マスごとに「押した回数が奇数か」。moves は押した回数の合計）
 *       今のライトは、問題のライトに、押したマスと上下左右の反転を重ねたもの（lightsOf）。押す順番は結果に関係しない
 * 入力：{ cell }（押したマスの番号）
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

// 押したマス（presses）を当てたあとのライト
export function lightsOf(puzzle, presses) {
    const { size } = puzzle;
    const lights = puzzle.lights.slice();
    presses.forEach((pressed, cell) => {
        if (pressed) neighbors(size, cell).forEach(i => { lights[i] ^= 1; });
    });
    return lights;
}

// 連立方程式「押す → ライトが target になる」を掃き出す。解がなければ null。
// あれば { x0（解の1つ）, basis（何も変えない押し方の一組。解は x0 にこれらの任意の和を足したもの）}
export function solveLinear(size, target) {
    const n = size * size;
    const rows = Array.from({ length: n }, (_, i) => {
        const row = new Uint8Array(n + 1);
        neighbors(size, i).forEach(j => { row[j] = 1; });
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
        for (let r = 0; r < n; r++) {
            if (r !== rank && rows[r][col]) for (let k = col; k <= n; k++) rows[r][k] ^= rows[rank][k];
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
        pivots.forEach((col, r) => { vec[col] = rows[r][free]; });
        basis.push(vec);
    }
    return { x0, basis };
}

// 今のライト（lights）をすべて消す、押すマスの数が最少の押し方。{ presses, weight, count（最少の押し方の数）}。解がなければ null
export function minSolution(size, lights) {
    const solved = solveLinear(size, lights);
    if (!solved) return null;
    const { x0, basis } = solved;
    let best = null;
    let bestWeight = Infinity;
    let count = 0;
    for (let mask = 0; mask < 1 << basis.length; mask++) {
        const x = x0.slice();
        basis.forEach((vec, k) => { if (mask >> k & 1) vec.forEach((v, i) => { x[i] ^= v; }); });
        const weight = x.reduce((a, b) => a + b, 0);
        if (weight < bestWeight) { best = x; bestWeight = weight; count = 1; } else if (weight === bestWeight) count++;
    }
    return { presses: best, weight: bestWeight, count };
}

// 最初の盤から、最少で何手で全部消せるか
export const minMoves = (puzzle) => minSolution(puzzle.size, puzzle.lights).weight;

export const isOff = (lights) => lights.every(v => v === 0);

// ---------- 問題を作る ----------

// 全部消えた盤から、ランダムなマスを逆に押して作る（必ず解ける）。答え（最少手数）が難しさの下限以上で、最少の押し方が1つのものだけを使う
export function generate(seed, difficulty) {
    const size = SIZES[difficulty] ?? SIZES.normal;
    const plan = PLAN[difficulty] ?? PLAN.normal;
    const random = createRandom(seed);
    const cells = Array.from({ length: size * size }, (_, i) => i);
    for (let attempt = 0; attempt < 500; attempt++) {
        const [low, high] = plan.scramble;
        const count = low + randomInt(random, high - low + 1);
        const presses = new Array(size * size).fill(0);
        shuffle(cells.slice(), random).slice(0, count).forEach(cell => { presses[cell] = 1; });
        const lights = lightsOf({ size, lights: new Array(size * size).fill(0) }, presses);
        if (isOff(lights)) continue;
        const best = minSolution(size, lights);
        if (best.count === 1 && best.weight >= plan.min) return { size, lights };
    }
    // ここには、ふつう来ない（確かめ用に、押す回数を決めた問題を返す）
    const presses = new Array(size * size).fill(0);
    presses[0] = 1;
    return { size, lights: lightsOf({ size, lights: new Array(size * size).fill(0) }, presses) };
}
