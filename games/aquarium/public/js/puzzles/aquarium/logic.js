/**
 * アクアリウム（Aquarium）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, regions, rows, cols }
 *     regions[cell]  マスがどの水槽か（0 から始まる番号。マスの番号は 行*size+列）。同じ番号のマスはつながっている
 *     rows[i]        上から i+1 行目で、水が入るマスの数（右に書く）
 *     cols[j]        左から j+1 列目で、水が入るマスの数（下に書く）。答えは入れない
 * 状態 state  = { levels }   levels[g] は水槽 g の水の量（0〜水槽の高さ）。水槽の底から数えて何段分まで水が入っているか
 * 入力 input  = { type: 'level', region, level }（水が減る入力には value: 0 も付ける。画面の共通の部品が「消す」音にする印で、ロジックは読まない）
 *
 * 決まり：水は重力で下から上へたまる。1つの水槽の中では、同じ行のマスは、すべて水が入るか、すべて入らない（水面は水槽全体で同じ高さ）
 * 水槽の高さ k ＝ その水槽がまたがる行の数。水の量 L のとき、水槽の下から L 段の行のマスすべてに水が入る
 * 各行・各列の、水が入るマスの数が、書かれた数字とちょうど同じなら完成
 */

import { createRandom, randomInt } from '../../random.js';

export const SPECS = {
    // pool：解が1つの問題を、いくつ作って、いちばん手ごたえのあるものを選ぶか　minWet：水を入れる水槽の、いちばん少ない数
    easy: { size: 5, perTank: 4.2, pool: 1, minWet: 3 },
    normal: { size: 7, perTank: 4.6, pool: 10 },
    hard: { size: 9, perTank: 5, pool: 40 }
};

// ---- 水槽の形（問題ごとに1回だけ作る） ----

const tankCache = new WeakMap();

// 水槽 g：{ id, cells, rmin, rmax, k（高さ）, rowCells[r]（その行のマス）, rowN[r]・colN[c]（水の量ごとでなく、全部入れたときの行・列ごとのマス数） }
export function tanksOf(puzzle) {
    if (tankCache.has(puzzle)) return tankCache.get(puzzle);
    const { size, regions } = puzzle;
    const count = Math.max(-1, ...regions) + 1;
    const tanks = Array.from({ length: count }, (_, id) => ({ id, cells: [], rmin: size, rmax: -1, k: 0, rowCells: [], rowN: new Array(size).fill(0), colN: new Array(size).fill(0) }));
    regions.forEach((g, cell) => {
        const t = tanks[g];
        const r = Math.floor(cell / size);
        t.cells.push(cell);
        t.rmin = Math.min(t.rmin, r);
        t.rmax = Math.max(t.rmax, r);
        t.rowN[r]++;
        t.colN[cell % size]++;
    });
    for (const t of tanks) {
        t.k = t.rmax - t.rmin + 1;
        t.rowCells = Array.from({ length: size }, () => []);
        t.cells.forEach(cell => t.rowCells[Math.floor(cell / size)].push(cell));
        // 水の量 L のときの、行ごと・列ごとの水が入るマスの数
        t.rowAt = [];
        t.colAt = [];
        for (let L = 0; L <= t.k; L++) {
            const rowAt = new Array(size).fill(0);
            const colAt = new Array(size).fill(0);
            for (const cell of t.cells) {
                if (Math.floor(cell / size) > t.rmax - L) {
                    rowAt[Math.floor(cell / size)]++;
                    colAt[cell % size]++;
                }
            }
            t.rowAt.push(rowAt);
            t.colAt.push(colAt);
        }
    }
    tankCache.set(puzzle, tanks);
    return tanks;
}

// 水槽のマスのうち、水が入っているか
export const isWet = (tank, size, cell, level) => Math.floor(cell / size) > tank.rmax - level;

// 水面の行（水がなければ null）
export const surfaceRow = (tank, level) => (level > 0 ? tank.rmax - level + 1 : null);

// マスを押したときの、その水槽の新しい水の量：そのマスの高さまで水を入れる。水面のマスをもう一度押すと、1段減る
export function levelAfterTap(puzzle, levels, cell) {
    const tank = tanksOf(puzzle)[puzzle.regions[cell]];
    const row = Math.floor(cell / puzzle.size);
    const level = levels[tank.id];
    if (level > 0 && row === tank.rmax - level + 1) return level - 1;
    return tank.rmax - row + 1;
}

// 線（line）：0〜size-1 が行、size〜2*size-1 が列
export const targetOf = (puzzle, line) => (line < puzzle.size ? puzzle.rows[line] : puzzle.cols[line - puzzle.size]);
export const lineName = (size, line) => (line < size ? `上から${line + 1}行目` : `左から${line - size + 1}列目`);
export function lineCells(size, line) {
    return line < size
        ? Array.from({ length: size }, (_, k) => line * size + k)
        : Array.from({ length: size }, (_, k) => k * size + (line - size));
}

// 水の量から、行・列ごとの水が入るマスの数
export function countsOf(puzzle, levels) {
    const { size } = puzzle;
    const rows = new Array(size).fill(0);
    const cols = new Array(size).fill(0);
    tanksOf(puzzle).forEach((t, g) => {
        const L = levels[g];
        for (let i = 0; i < size; i++) {
            rows[i] += t.rowAt[L][i];
            cols[i] += t.colAt[L][i];
        }
    });
    return { rows, cols };
}

// ---- 解の数え上げ（水槽ごとに水の量を選び、行・列の残りで枝を刈る） ----

// puzzle の解を limit 個まで数える。{ count, levels }（levels は最初の解。なければ null）
export function countSolutions(puzzle, limit = 2) {
    const { size, rows, cols } = puzzle;
    const tanks = tanksOf(puzzle);
    const order = tanks.map(t => t.id).sort((a, b) => tanks[b].cells.length - tanks[a].cells.length || a - b);
    const curRow = new Array(size).fill(0);
    const curCol = new Array(size).fill(0);
    // まだ決めていない水槽が、いちばん多く入れられる数
    const remRow = new Array(size).fill(0);
    const remCol = new Array(size).fill(0);
    for (const t of tanks) for (let i = 0; i < size; i++) { remRow[i] += t.rowN[i]; remCol[i] += t.colN[i]; }
    const picked = new Array(tanks.length).fill(0);
    let count = 0;
    let first = null;
    const go = (index) => {
        if (index === order.length) {
            if (curRow.every((v, i) => v === rows[i]) && curCol.every((v, i) => v === cols[i])) {
                count++;
                if (!first) first = picked.slice();
            }
            return;
        }
        const t = tanks[order[index]];
        for (let i = 0; i < size; i++) { remRow[i] -= t.rowN[i]; remCol[i] -= t.colN[i]; }
        for (let L = 0; L <= t.k && count < limit; L++) {
            let ok = true;
            for (let i = 0; i < size && ok; i++) {
                const r = curRow[i] + t.rowAt[L][i];
                const c = curCol[i] + t.colAt[L][i];
                if (r > rows[i] || r + remRow[i] < rows[i] || c > cols[i] || c + remCol[i] < cols[i]) ok = false;
            }
            if (!ok) continue;
            for (let i = 0; i < size; i++) { curRow[i] += t.rowAt[L][i]; curCol[i] += t.colAt[L][i]; }
            picked[t.id] = L;
            go(index + 1);
            for (let i = 0; i < size; i++) { curRow[i] -= t.rowAt[L][i]; curCol[i] -= t.colAt[L][i]; }
        }
        for (let i = 0; i < size; i++) { remRow[i] += t.rowN[i]; remCol[i] += t.colN[i]; }
    };
    go(0);
    return { count, levels: first };
}

// 唯一の解（水の量の配列）。なければ null
const answerCache = new WeakMap();
export function solutionLevels(puzzle) {
    if (!answerCache.has(puzzle)) {
        const { count, levels } = countSolutions(puzzle, 2);
        answerCache.set(puzzle, count === 1 ? levels : null);
    }
    return answerCache.get(puzzle);
}

// ---- 問題を作る ----

// 水槽に分ける：種から、縦に少し伸びやすく広げる。1マスだけの水槽は、となりにくっつける
export function makeRegions(size, perTank, random) {
    const n = size * size;
    const count = Math.max(3, Math.round(n / perTank));
    const regions = new Array(n).fill(-1);
    const starts = new Set();
    while (starts.size < count) starts.add(randomInt(random, n));
    [...starts].forEach((cell, g) => { regions[cell] = g; });
    const frontier = (cell) => {
        const r = Math.floor(cell / size);
        const c = cell % size;
        const list = [];
        if (r > 0) list.push(cell - size, cell - size);
        if (r < size - 1) list.push(cell + size, cell + size);
        if (c > 0) list.push(cell - 1);
        if (c < size - 1) list.push(cell + 1);
        return list;
    };
    let left = n - count;
    for (let guard = 0; left > 0 && guard < 100000; guard++) {
        const cell = randomInt(random, n);
        if (regions[cell] < 0) continue;
        const options = frontier(cell).filter(x => regions[x] < 0);
        if (!options.length) continue;
        regions[options[randomInt(random, options.length)]] = regions[cell];
        left--;
    }
    // 1マスの水槽を、となりの水槽に入れる
    for (let g = 0; g < count; g++) {
        const cells = regions.map((x, i) => (x === g ? i : -1)).filter(i => i >= 0);
        if (cells.length !== 1) continue;
        const near = frontier(cells[0]).filter(x => regions[x] !== g);
        if (near.length) regions[cells[0]] = regions[near[randomInt(random, near.length)]];
    }
    // 番号を詰める
    const ids = [...new Set(regions)];
    return regions.map(g => ids.indexOf(g));
}

// 手ごたえの目安：理屈（伝播）の回数に、先読みが要るなら加える
function challengeOf(puzzle) {
    const p = propagate(puzzle, fullDomains(puzzle));
    const stuck = p.domains.some(d => single(d) < 0);
    return p.rounds + (stuck ? 6 : 0);
}

// これ以上のシードは、minWet を足す前の作り方で作る（前からの「続きから」を、同じ問題で開くため。game.js がシードを直す）
export const LEGACY_SEED = 2 ** 31;

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const size = spec.size;
    const legacy = seed >= LEGACY_SEED;
    const minWet = legacy ? 0 : (spec.minWet ?? 0);
    const random = createRandom(((legacy ? seed - LEGACY_SEED : seed) >>> 0) * 2654435761 + size);
    let best = null;
    let bestScore = -1;
    let found = 0;
    for (let round = 0; round < 600 && found < spec.pool; round++) {
        const regions = makeRegions(size, spec.perTank, random);
        const base = { size, regions, rows: [], cols: [] };
        const tanks = tanksOf(base);
        if (tanks.some(t => t.k < 2)) continue; // 高さ1の水槽は、満杯か空かだけで、つまらない
        // 同じ水槽の分け方で、水の量を何通りか試す
        for (let attempt = 0; attempt < 30; attempt++) {
            const levels = tanks.map(t => randomInt(random, t.k + 1));
            if (levels.filter(v => v > 0).length < minWet) continue;
            const { rows, cols } = countsOf(base, levels);
            if (rows.every(v => v === 0) || cols.every(v => v === 0)) continue;
            const puzzle = { size, regions, rows, cols };
            if (countSolutions(puzzle, 2).count !== 1) continue;
            found++;
            const score = spec.pool > 1 ? challengeOf(puzzle) : 0;
            if (score > bestScore) { best = puzzle; bestScore = score; }
            break;
        }
    }
    if (!best) throw new Error('問題を作れませんでした');
    return best;
}

// ---- 判定 ----

// 線ごとの様子：水が入ったマスの数・数字
export function lineStatus(puzzle, levels) {
    const { rows, cols } = countsOf(puzzle, levels);
    return Array.from({ length: 2 * puzzle.size }, (_, line) => {
        const sum = line < puzzle.size ? rows[line] : cols[line - puzzle.size];
        const target = targetOf(puzzle, line);
        return { line, sum, target, ok: sum === target, over: sum > target };
    });
}

// { solved, errors }：errors は、いまの時点でまちがいのマス（水が入ったマスの数が数字を超えた行・列の、水が入ったマス）
export function judge(puzzle, state) {
    const { size } = puzzle;
    const tanks = tanksOf(puzzle);
    const status = lineStatus(puzzle, state.levels);
    const errors = new Set();
    for (const s of status) {
        if (!s.over) continue;
        for (const cell of lineCells(size, s.line)) if (isWet(tanks[puzzle.regions[cell]], size, cell, state.levels[puzzle.regions[cell]])) errors.add(cell);
    }
    return { solved: status.every(s => s.ok), errors: [...errors].sort((a, b) => a - b), status };
}

// ---- 理屈で決まる水槽 ----
// 水槽ごとに、水の量の候補（ビットの集まり）を持つ。行・列ごとに、
// 「ほかの水槽が最大でも m マス・最低でも n マス入れる」から、この水槽の入れ方の上限と下限を決め、外れる候補を消す

export const fullDomains = (puzzle) => tanksOf(puzzle).map(t => (1 << (t.k + 1)) - 1);

// 伝播：domains を縮める。{ domains, contradiction, why }。why[g] は、水槽 g の候補を最後に消した理由 { line, kind: 'low'|'high', bound }
export function propagate(puzzle, start) {
    const { size } = puzzle;
    const tanks = tanksOf(puzzle);
    const domains = start.slice();
    const why = new Array(tanks.length).fill(null);
    const contribution = (t, L, line) => (line < size ? t.rowAt[L][line] : t.colAt[L][line - size]);
    let rounds = 0;
    for (let guard = 0; guard < 200; guard++) {
        rounds++;
        let changed = false;
        for (let line = 0; line < 2 * size; line++) {
            const target = targetOf(puzzle, line);
            const lo = [];
            const hi = [];
            let sumLo = 0;
            let sumHi = 0;
            tanks.forEach((t, g) => {
                let mn = Infinity;
                let mx = -Infinity;
                for (let L = 0; L <= t.k; L++) {
                    if (!((domains[g] >> L) & 1)) continue;
                    const c = contribution(t, L, line);
                    if (c < mn) mn = c;
                    if (c > mx) mx = c;
                }
                if (mn === Infinity) { mn = 0; mx = 0; }
                lo.push(mn); hi.push(mx);
                sumLo += mn; sumHi += mx;
            });
            if (sumLo > target || sumHi < target) return { domains, contradiction: true, why, rounds };
            tanks.forEach((t, g) => {
                const needMin = target - (sumHi - hi[g]); // この水槽が、この線に最低入れる数
                const needMax = target - (sumLo - lo[g]); // 最大でも入れられる数
                for (let L = 0; L <= t.k; L++) {
                    if (!((domains[g] >> L) & 1)) continue;
                    const c = contribution(t, L, line);
                    if (c < needMin) { domains[g] &= ~(1 << L); why[g] = { line, kind: 'low', bound: needMin, others: sumHi - hi[g] }; changed = true; }
                    else if (c > needMax) { domains[g] &= ~(1 << L); why[g] = { line, kind: 'high', bound: needMax, others: sumLo - lo[g] }; changed = true; }
                }
                if (domains[g] === 0) { changed = false; }
            });
            if (domains.some(d => d === 0)) return { domains, contradiction: true, why, rounds };
        }
        if (!changed) break;
    }
    return { domains, contradiction: false, why, rounds };
}

const single = (mask) => (mask !== 0 && (mask & (mask - 1)) === 0 ? Math.log2(mask) : -1);

// 線1本だけで水の量が決まる水槽（pending が真のもの）。{ tank, level, why: { line, others: [最少, 最多], bounds: [最少, 最多], low, high } } か、なければ null
// ほかの水槽は domains の候補の幅だけを使う。low・high は、下限・上限のどちらで候補が消えたか
export function lineDeduction(puzzle, domains, pending = () => true) {
    const { size } = puzzle;
    const tanks = tanksOf(puzzle);
    for (let line = 0; line < 2 * size; line++) {
        const at = (t, v) => (line < size ? t.rowAt[v][line] : t.colAt[v][line - size]);
        const ranges = tanks.map(t => {
            const values = [];
            for (let v = 0; v <= t.k; v++) if ((domains[t.id] >> v) & 1) values.push(at(t, v));
            return [Math.min(...values), Math.max(...values)];
        });
        const sumLo = ranges.reduce((a, r) => a + r[0], 0);
        const sumHi = ranges.reduce((a, r) => a + r[1], 0);
        const target = targetOf(puzzle, line);
        for (const t of tanks) {
            if (!pending(t.id) || single(domains[t.id]) >= 0) continue;
            const others = [sumLo - ranges[t.id][0], sumHi - ranges[t.id][1]];
            const bounds = [target - others[1], target - others[0]];
            let rest = domains[t.id];
            let low = false;
            let high = false;
            for (let v = 0; v <= t.k; v++) {
                if (!((rest >> v) & 1)) continue;
                if (at(t, v) < bounds[0]) { rest &= ~(1 << v); low = true; }
                else if (at(t, v) > bounds[1]) { rest &= ~(1 << v); high = true; }
            }
            if (single(rest) >= 0) return { tank: t.id, level: single(rest), why: { line, others, bounds, low, high } };
        }
    }
    return null;
}

// 先読み：水槽の水の量を仮定して伝播し、矛盾すれば、その量は消える。決まった水槽があれば { tank, level }
export function lookaheadDeduction(puzzle, domains, skip = () => false) {
    const tanks = tanksOf(puzzle);
    for (let g = 0; g < tanks.length; g++) {
        if (single(domains[g]) >= 0 || skip(g)) continue;
        let rest = domains[g];
        for (let L = 0; L <= tanks[g].k; L++) {
            if (!((domains[g] >> L) & 1)) continue;
            const trial = domains.slice();
            trial[g] = 1 << L;
            if (propagate(puzzle, trial).contradiction) rest &= ~(1 << L);
        }
        if (rest !== domains[g] && single(rest) >= 0) return { tank: g, level: single(rest) };
    }
    return null;
}

// 理屈で決まる手が、いくつの手で全部解けるかの目安（ステージ作りに使う）
export function effortOf(puzzle) {
    const answer = solutionLevels(puzzle);
    let domains = fullDomains(puzzle);
    let total = 0;
    for (let guard = 0; guard < 400; guard++) {
        const p = propagate(puzzle, domains);
        domains = p.domains;
        const open = domains.map((d, g) => (single(d) < 0 ? g : -1)).filter(g => g >= 0);
        if (open.length === 0) return total + domains.length / 4;
        total += 1;
        const look = lookaheadDeduction(puzzle, domains);
        if (look) { domains = domains.slice(); domains[look.tank] = 1 << look.level; total += 4; continue; }
        domains = domains.slice();
        domains[open[0]] = 1 << answer[open[0]];
        total += 10;
    }
    return total;
}

export { single };
