// games/nonogram からコピーしたファイル。ここでは直さず、games/nonogram で直してから同期する
/**
 * お絵かきロジック（ノノグラム）のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ width, height, rows: [[数字…]…], cols: [[数字…]…] }（数字のない列は []。画面では 0 と出す）
 * 状態：{ cells: [0|1|2 …] }（0 未定・1 塗る・2 ×。左上から行ごと）
 * 入力：{ cells: [マスの番号…], value: 0|1|2 }（なぞった・押したマスをまとめて同じ値にする）
 *
 * 色つきの絵（シードが COLOR_SEED 以上）は、問題に colors（色の数）・rowColors・colColors（数字と同じ並びの色の番号 1〜colors）が付く
 * 状態と入力の値は、色1が 1、色2〜4が 3〜5（0 未定と 2 × は白黒と同じ）
 *
 * 数字がかくれた絵（シードが HIDDEN_SEED 以上）は、数字の一部が 0（画面では ？。長さは1以上の何か）で、puzzle.hidden が true。状態と入力は白黒と同じ
 *
 * モザイク絵（シードが MOSAIC_SEED 以上）は、数字が盤の中にある（問題の形と作り方は mosaic.js）。状態と入力は白黒と同じ
 */

import { createRandom, randomInt } from '../../random.js';

export const EMPTY = 0;
export const FILLED = 1;
export const CROSS = 2;

// 行の解き方で使う値：-1 未定・0 白・1 黒
const UNKNOWN = -1;

export const SIZES = { easy: 5, normal: 10, hard: 15 };

export const COLOR_SEED = 2 ** 32; // これ以上のシードは色つきの絵
export const HIDDEN_SEED = 2 ** 33; // これ以上のシードは数字がかくれた絵
export const MOSAIC_SEED = 2 ** 34; // これ以上のシードはモザイク絵（mosaic.js）
export const COLOR_COUNTS = { easy: 2, normal: 3, hard: 4 };
export const valueOfColor = (color) => (color === 1 ? FILLED : color + 1);
export const colorOfValue = (value) => (value === FILLED ? 1 : value >= 3 ? value - 1 : 0);

// ---------- 1行の解き方 ----------

// 数字（clue）と、今わかっているマス（-1・0・1）から、どの並べ方でも同じになるマスを決める
// 返り値：新しい行（矛盾すれば null）
// 数字の 0 は「かくれた数字」（1以上のどれか）
// starts（数字と同じ数の配列）を渡すと、数字ごとに、置ける始まりの位置を小さい順に足す（ヒントの理由に使う）
export function solveLine(clue, line, starts = null) {
    const n = line.length;
    const k = clue.length;
    // 白（0）・黒（1）の数の累積（区間に白・黒があるかを O(1) で調べる）
    const zeros = new Int16Array(n + 1);
    const ones = new Int16Array(n + 1);
    for (let i = 0; i < n; i++) {
        zeros[i + 1] = zeros[i] + (line[i] === 0 ? 1 : 0);
        ones[i + 1] = ones[i] + (line[i] === 1 ? 1 : 0);
    }
    const W = k + 1;
    // fits[i * W + j]：i 番目のマスから後ろに、j 番目からの塊を置けるか
    const fits = new Uint8Array((n + 1) * W);
    // j 番目の塊の長さの候補は shortest(j)〜longest(j)
    const shortest = (j) => clue[j] || 1;
    const longest = (j) => clue[j] || n;
    const canPlace = (i, size) => {
        const end = i + size;
        return end <= n && zeros[end] - zeros[i] === 0 && (end === n || line[end] !== 1);
    };
    const nextOf = (i, size) => Math.min(i + size + 1, n);
    for (let i = n; i >= 0; i--) {
        fits[i * W + k] = ones[n] - ones[i] === 0 ? 1 : 0;
        for (let j = k - 1; j >= 0; j--) {
            if (i === n) continue;
            let ok = line[i] !== 1 && fits[(i + 1) * W + j];
            for (let size = shortest(j); !ok && size <= longest(j) && i + size <= n; size++) {
                ok = canPlace(i, size) && fits[nextOf(i, size) * W + j + 1];
            }
            fits[i * W + j] = ok ? 1 : 0;
        }
    }
    if (!fits[0]) return null;

    // 前から、たどり着ける置き方だけをたどって、黒になりうる・白になりうるマスに印を付ける
    const canFill = new Uint8Array(n);
    const canEmpty = new Uint8Array(n);
    const reach = new Uint8Array((n + 1) * W);
    reach[0] = 1;
    for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= k; j++) {
            if (!reach[i * W + j] || !fits[i * W + j]) continue;
            if (j === k) {
                for (let x = i; x < n; x++) canEmpty[x] = 1;
                continue;
            }
            if (i < n && line[i] !== 1 && fits[(i + 1) * W + j]) {
                canEmpty[i] = 1;
                reach[(i + 1) * W + j] = 1;
            }
            let placed = false;
            for (let size = shortest(j); size <= longest(j) && i + size <= n; size++) {
                if (!canPlace(i, size) || !fits[nextOf(i, size) * W + j + 1]) continue;
                if (!placed) starts?.[j].push(i);
                placed = true;
                const end = i + size;
                for (let x = i; x < end; x++) canFill[x] = 1;
                if (end < n) canEmpty[end] = 1;
                reach[nextOf(i, size) * W + j + 1] = 1;
            }
        }
    }
    const result = line.slice();
    for (let i = 0; i < n; i++) {
        if (canFill[i] && !canEmpty[i]) result[i] = 1;
        else if (canEmpty[i] && !canFill[i]) result[i] = 0;
    }
    return result;
}

// ---------- 盤面 ----------

export const rowCells = (puzzle, r) => Array.from({ length: puzzle.width }, (_, c) => r * puzzle.width + c);
export const colCells = (puzzle, c) => Array.from({ length: puzzle.height }, (_, r) => r * puzzle.width + c);

// 行と列の一覧（{ kind: 'row'|'col', index, clue, cells }）
export function linesOf(puzzle) {
    const lines = [];
    for (let r = 0; r < puzzle.height; r++) lines.push({ kind: 'row', index: r, clue: puzzle.rows[r], colors: puzzle.rowColors?.[r], cells: rowCells(puzzle, r) });
    for (let c = 0; c < puzzle.width; c++) lines.push({ kind: 'col', index: c, clue: puzzle.cols[c], colors: puzzle.colColors?.[c], cells: colCells(puzzle, c) });
    return lines;
}

// 行の解き方を、変わらなくなるまで繰り返す。grid は -1・0・1 の配列（書き換える）
// 返り値：矛盾がなければ true
export function propagate(puzzle, grid) {
    const lines = linesOf(puzzle);
    const dirty = new Set(lines.map((_, i) => i));
    const linesOfCell = (cell) => [Math.floor(cell / puzzle.width), puzzle.height + (cell % puzzle.width)];
    while (dirty.size) {
        const [index] = dirty;
        dirty.delete(index);
        const line = lines[index];
        const before = line.cells.map(cell => grid[cell]);
        const after = solveLine(line.clue, before);
        if (!after) return false;
        after.forEach((value, i) => {
            if (value === before[i]) return;
            const cell = line.cells[i];
            grid[cell] = value;
            linesOfCell(cell).forEach(other => { if (other !== index) dirty.add(other); });
        });
    }
    return true;
}

// 解の数を数える（limit まで）。行の解き方で決まらないときだけ、マスを仮に決めて分ける
export function countSolutions(puzzle, limit = 2) {
    let count = 0;
    let first = null;
    const search = (grid) => {
        if (count >= limit) return;
        if (!propagate(puzzle, grid)) return;
        const unknown = grid.indexOf(UNKNOWN);
        if (unknown < 0) {
            count++;
            if (!first) first = grid.slice();
            return;
        }
        for (const value of [1, 0]) {
            const next = grid.slice();
            next[unknown] = value;
            search(next);
        }
    };
    search(new Array(puzzle.width * puzzle.height).fill(UNKNOWN));
    return { count, grid: first };
}

// 行の解き方だけで全部決まるか
export function lineSolvable(puzzle) {
    const grid = new Array(puzzle.width * puzzle.height).fill(UNKNOWN);
    return propagate(puzzle, grid) && !grid.includes(UNKNOWN);
}

// ---------- 数字 ----------

// 行（0・1 の並び）の黒の塊の長さ
export function runsOf(values) {
    const runs = [];
    let run = 0;
    for (const value of values) {
        if (value === 1) run++;
        else if (run) {
            runs.push(run);
            run = 0;
        }
    }
    if (run) runs.push(run);
    return runs;
}

export function cluesOf(grid, width, height) {
    const rows = [];
    const cols = [];
    for (let r = 0; r < height; r++) rows.push(runsOf(grid.slice(r * width, (r + 1) * width)));
    for (let c = 0; c < width; c++) cols.push(runsOf(Array.from({ length: height }, (_, r) => grid[r * width + c])));
    return { rows, cols };
}

// ---------- 生成 ----------

// まとまりのある絵（ただの砂嵐にしない）：乱数で塗ってから、まわりの多数決で2回ならす
export function randomPicture(size, random, density) {
    let grid = Array.from({ length: size * size }, () => (random() < density ? 1 : 0));
    for (let pass = 0; pass < 2; pass++) {
        grid = grid.map((value, i) => {
            const r = Math.floor(i / size);
            const c = i % size;
            let filled = 0;
            let total = 0;
            for (let dr = -1; dr <= 1; dr++) {
                for (let dc = -1; dc <= 1; dc++) {
                    const rr = r + dr;
                    const cc = c + dc;
                    if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
                    total++;
                    filled += grid[rr * size + cc];
                }
            }
            // ならす強さは弱め（自分を多めに数える）。境目のマスだけが入れ替わる
            const score = (filled + value * 2) / (total + 2);
            if (score > 0.62) return 1;
            if (score < 0.38) return 0;
            return value;
        });
    }
    return grid;
}

// 行の解き方で決まらないマスを1つずつ入れ替えて、決まる絵に近づける
function makeLineSolvable(grid, size, random, maxFixes) {
    for (let fix = 0; fix <= maxFixes; fix++) {
        const clues = cluesOf(grid, size, size);
        const puzzle = { width: size, height: size, ...clues };
        const work = new Array(size * size).fill(UNKNOWN);
        propagate(puzzle, work);
        const unknown = [];
        work.forEach((value, i) => { if (value === UNKNOWN) unknown.push(i); });
        if (!unknown.length) return puzzle;
        const cell = unknown[randomInt(random, unknown.length)];
        grid[cell] = 1 - grid[cell];
    }
    return null;
}

// ---------- 色つき ----------
// マスの候補は、ビットの集まりで持つ（ビット0 は白、ビット c は色 c）

export const single = (mask) => (mask & (mask - 1)) === 0;
export const maskOfValue = (value, colors) => (value === EMPTY ? (2 << colors) - 1 : value === CROSS ? 1 : 1 << colorOfValue(value));

// 1行の解き方（色つき）。同じ色の塊の間は1マス以上あけ、違う色どうしは続けてよい
// 返り値：候補を絞った新しい行（置き方がなければ null）
export function solveColorLine(clue, colors, line) {
    const n = line.length;
    const k = clue.length;
    const W = k + 1;
    const gapped = (j) => j + 1 < k && colors[j + 1] === colors[j]; // 次の塊との間に、白が要る
    const canPlace = (i, j) => {
        const end = i + clue[j];
        if (end > n) return false;
        for (let x = i; x < end; x++) if (!(line[x] & (1 << colors[j]))) return false;
        return !gapped(j) || (end < n && (line[end] & 1) === 1);
    };
    const nextOf = (i, j) => i + clue[j] + (gapped(j) ? 1 : 0);
    const fits = new Uint8Array((n + 1) * W);
    fits[n * W + k] = 1;
    for (let i = n - 1; i >= 0; i--) {
        for (let j = k; j >= 0; j--) {
            const skip = (line[i] & 1) && fits[(i + 1) * W + j];
            const place = j < k && canPlace(i, j) && fits[nextOf(i, j) * W + j + 1];
            fits[i * W + j] = skip || place ? 1 : 0;
        }
    }
    if (!fits[0]) return null;
    const result = new Array(n).fill(0);
    const reach = new Uint8Array((n + 1) * W);
    reach[0] = 1;
    for (let i = 0; i < n; i++) {
        for (let j = 0; j <= k; j++) {
            if (!reach[i * W + j]) continue;
            if ((line[i] & 1) && fits[(i + 1) * W + j]) {
                result[i] |= 1;
                reach[(i + 1) * W + j] = 1;
            }
            if (j < k && canPlace(i, j) && fits[nextOf(i, j) * W + j + 1]) {
                const end = i + clue[j];
                for (let x = i; x < end; x++) result[x] |= 1 << colors[j];
                if (gapped(j)) result[end] |= 1;
                reach[nextOf(i, j) * W + j + 1] = 1;
            }
        }
    }
    return result;
}

// 行の解き方を繰り返す。grid は候補の配列（書き換える）。矛盾がなければ true
// found があれば、マスが1つに決まった行が出た所で止め、その行を返させる
export function propagateColor(puzzle, grid, found = null) {
    const lines = linesOf(puzzle);
    const dirty = new Set(lines.map((_, i) => i));
    while (dirty.size) {
        const [index] = dirty;
        dirty.delete(index);
        const line = lines[index];
        const before = line.cells.map(cell => grid[cell]);
        const after = solveColorLine(line.clue, line.colors, before);
        if (!after) return false;
        let stop = false;
        after.forEach((mask, i) => {
            if (mask === before[i]) return;
            const cell = line.cells[i];
            grid[cell] = mask;
            if (found && single(mask) && found(line, cell, mask)) stop = true;
            const others = [Math.floor(cell / puzzle.width), puzzle.height + (cell % puzzle.width)];
            others.forEach(other => { if (other !== index) dirty.add(other); });
        });
        if (stop) return true;
    }
    return true;
}

export const blankDomains = (puzzle) => new Array(puzzle.width * puzzle.height).fill((2 << puzzle.colors) - 1);

export function countColorSolutions(puzzle, limit = 2) {
    let count = 0;
    let first = null;
    const search = (grid) => {
        if (count >= limit) return;
        if (!propagateColor(puzzle, grid)) return;
        const open = grid.findIndex(mask => !single(mask));
        if (open < 0) {
            count++;
            if (!first) first = grid.map(mask => Math.log2(mask)); // 色の番号（白は 0）
            return;
        }
        for (let c = 0; c <= puzzle.colors; c++) {
            if (!(grid[open] & (1 << c))) continue;
            const next = grid.slice();
            next[open] = 1 << c;
            search(next);
        }
    };
    search(blankDomains(puzzle));
    return { count, grid: first };
}

// 行の中の、色つきの塊（[長さ, 色]）。values は色の番号（白は 0）
export function colorRunsOf(values) {
    const runs = [];
    let prev = 0;
    for (const color of values) {
        if (color && color === prev) runs[runs.length - 1][0]++;
        else if (color) runs.push([1, color]);
        prev = color;
    }
    return runs;
}

function colorPuzzle(grid, size, colors) {
    const puzzle = { width: size, height: size, colors, rows: [], cols: [], rowColors: [], colColors: [] };
    for (let i = 0; i < size; i++) {
        const row = colorRunsOf(grid.slice(i * size, (i + 1) * size));
        const col = colorRunsOf(Array.from({ length: size }, (_, r) => grid[r * size + i]));
        puzzle.rows.push(row.map(run => run[0]));
        puzzle.rowColors.push(row.map(run => run[1]));
        puzzle.cols.push(col.map(run => run[0]));
        puzzle.colColors.push(col.map(run => run[1]));
    }
    return puzzle;
}

// 色のかたまりがある絵：塗る所は白黒と同じ作り方で、色は近い「色の点」の色にする。行の解き方で決まらないマスは入れ替える
function generateColor(seed, difficulty) {
    const size = SIZES[difficulty] ?? SIZES.normal;
    const colors = COLOR_COUNTS[difficulty] ?? COLOR_COUNTS.normal;
    const random = createRandom(seed);
    for (let attempt = 0; attempt < 200; attempt++) {
        const shape = randomPicture(size, random, 0.55 + random() * 0.15);
        const points = Array.from({ length: colors * 2 }, (_, i) => ({ r: random() * size, c: random() * size, color: (i % colors) + 1 }));
        const grid = shape.map((value, i) => {
            if (!value) return 0;
            const r = Math.floor(i / size) + 0.5;
            const c = (i % size) + 0.5;
            const near = (p) => (p.r - r) ** 2 + (p.c - c) ** 2;
            return points.reduce((best, p) => (near(p) < near(best) ? p : best)).color;
        });
        for (let fix = 0; fix <= size * 3; fix++) {
            const puzzle = colorPuzzle(grid, size, colors);
            const work = blankDomains(puzzle);
            propagateColor(puzzle, work);
            const unknown = [];
            work.forEach((mask, i) => { if (!single(mask)) unknown.push(i); });
            if (!unknown.length) {
                const filled = grid.filter(Boolean).length;
                if (filled < size * size * 0.3 || filled > size * size * 0.85 || new Set(grid.filter(Boolean)).size < colors) break;
                return puzzle;
            }
            const cell = unknown[randomInt(random, unknown.length)];
            grid[cell] = (grid[cell] + 1 + randomInt(random, colors)) % (colors + 1);
        }
    }
    throw new Error('色つきのお絵かきロジックの問題を作れませんでした');
}

// ---------- 数字がかくれた絵 ----------

// かくす数字の割合（行の解き方で決まる範囲で、ここまで）
export const HIDDEN_RATES = { easy: 0.25, normal: 0.25, hard: 0.25 };

// 塊の並びが数字と合うか（0 はどんな長さでもよい）
export const matchesClue = (runs, clue) => runs.length === clue.length && runs.every((run, i) => !clue[i] || run === clue[i]);

// 白黒の問題の数字を、乱数の順に1つずつかくす。行の解き方で全部決まらなくなる数字は戻す
function generateHidden(seed, difficulty) {
    const random = createRandom(seed);
    for (let attempt = 0; attempt < 50; attempt++) {
        const base = generate(randomInt(random, 2 ** 31), difficulty);
        const puzzle = { ...base, rows: base.rows.map(clue => clue.slice()), cols: base.cols.map(clue => clue.slice()), hidden: true };
        const spots = [...puzzle.rows, ...puzzle.cols].flatMap(clue => clue.map((_, i) => ({ clue, i })));
        const target = Math.round(spots.length * (HIDDEN_RATES[difficulty] ?? HIDDEN_RATES.normal));
        for (let i = spots.length - 1; i > 0; i--) {
            const j = randomInt(random, i + 1);
            [spots[i], spots[j]] = [spots[j], spots[i]];
        }
        let done = 0;
        for (const { clue, i } of spots) {
            if (done >= target) break;
            const value = clue[i];
            clue[i] = 0;
            if (lineSolvable(puzzle)) done++;
            else clue[i] = value;
        }
        if (done >= Math.max(2, Math.ceil(target / 2))) return puzzle;
    }
    throw new Error('数字がかくれたお絵かきロジックの問題を作れませんでした');
}

// 同じシードと難しさからは、同じ問題になる
export function generate(seed, difficulty = 'normal') {
    if (seed >= HIDDEN_SEED) return generateHidden(seed, difficulty);
    if (seed >= COLOR_SEED) return generateColor(seed, difficulty);
    const size = SIZES[difficulty] ?? SIZES.normal;
    const random = createRandom(seed);
    for (let attempt = 0; ; attempt++) {
        const density = 0.5 + random() * 0.15;
        const grid = randomPicture(size, random, density);
        const filled = grid.reduce((a, b) => a + b, 0);
        // 真っ白・真っ黒に近い絵は解きごたえがないので作り直す
        if (filled < size * size * 0.3 || filled > size * size * 0.8) continue;
        const puzzle = makeLineSolvable(grid, size, random, size * 3);
        if (puzzle) return puzzle;
        if (attempt > 200) throw new Error('お絵かきロジックの問題を作れませんでした');
    }
}
