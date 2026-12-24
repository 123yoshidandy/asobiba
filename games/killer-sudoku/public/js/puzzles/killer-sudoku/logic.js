/**
 * キラーナンプレ（キラーサドク）のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ size, boxWidth, boxHeight, givens: [0|1..size …], cages: [{ cells: [マス …], sum }] }
 *   givens  最初からある数字（0 は空き。左上から行ごと）。やさしい・ふつうにだけある（むずかしいは全部 0）
 *   cages   ケージ（点線で囲んだ2〜5マス）。cells の数字の合計が sum。同じケージに同じ数字は使えない。全マスがどれか1つのケージに入る
 *           大きさ「計算まぜ」では、一部のケージに op が付き、sum は「op: '-' なら2マスの差」「op: '*' なら積」（op のないケージは合計）
 * 状態：{ values: [0|1..size …], notes: [ビット …] }（values は書いた数字で、最初からある数字のマスは 0 のまま。notes はメモの数字（1 << 数字））
 * 入力：{ type: 'set', cell, value }（数字を書く。value 0 で消す。どちらもそのマスのメモは消える）
 *       { type: 'note', cell, value }（メモの数字を付け外しする。数字を書いたマスには付けない）
 *
 * 問題は、完成した盤をシードで作り、ケージに分けて、「解が1つ」になるまで作り直して作る。
 * 解が1つかどうかは探索で確かめる（countSolutions）。解が2つ見つかったら、その2つ目の解を壊すようにケージを組み替える（repair）。
 * ヒントのための理屈（nextDeduction）は、候補の数字・ケージの合計の組み合わせ・「行や列の合計は45」の4つ（下を見る）
 */

import { createRandom, shuffle } from '../../random.js';

// 難しさごとの大きさと作り方。やさしい＝6×6の入門盤（数独と同じ 2×3 の枠）・ふつう＝9×9で数字が少しある・むずかしい＝9×9で数字なし
export const SPECS = {
    easy: { size: 6, boxWidth: 3, boxHeight: 2, givens: 9, maxCage: 4, weights: [4, 4, 2] },
    normal: { size: 9, boxWidth: 3, boxHeight: 3, givens: 10, maxCage: 5, weights: [5, 4, 3, 1] },
    hard: { size: 9, boxWidth: 3, boxHeight: 3, givens: 0, maxCage: 5, weights: [6, 5, 2, 1] }
};

// 大きさ「6×6」（難しさとは別）：どの難しさも 6×6 で、最初の数字の数だけが違う
const SIX = { size: 6, boxWidth: 3, boxHeight: 2, maxCage: 4, weights: [4, 4, 2] };
export const SIX_SPECS = {
    easy: { ...SIX, givens: 9 },
    normal: { ...SIX, givens: 4 },
    hard: { ...SIX, givens: 0, maxCage: 5, weights: [5, 4, 2, 1] }
};

// 大きさ「計算まぜ」：9×9 のまま、ケージの一部を差・積にする（どの難しさも 9×9）
const MIX = { size: 9, boxWidth: 3, boxHeight: 3, maxCage: 4, weights: [5, 4, 2], ops: true };
export const MIX_SPECS = {
    easy: { ...MIX, givens: 20 },
    normal: { ...MIX, givens: 10 },
    hard: { ...MIX, givens: 4 }
};
// ケージのうち、差・積にする割合（差は2マス、積は2〜3マスのケージだけ）
const OP_RATE = 0.35;

// 大きさは問題のシードで分ける。6×6 のシードは、ふだんの乱数のシード（2^32 未満）と重ならない所に置く（乱数に使うのは下の32ビット）
const SIX_BASE = 2 ** 40;
const MIX_BASE = 2 ** 41;
export const variantSeed = (variant, seed) => (variant === 'six' ? SIX_BASE : variant === 'mix' ? MIX_BASE : 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (Number(seed) >= MIX_BASE ? 'mix' : Number(seed) >= SIX_BASE ? 'six' : 'standard');

export const bitOf = (digit) => 1 << digit;
export const bitCount = (mask) => {
    let count = 0;
    for (let m = mask; m; m &= m - 1) count++;
    return count;
};
export const digitsOf = (mask) => {
    const digits = [];
    for (let d = 1; mask >> d; d++) if (mask & bitOf(d)) digits.push(d);
    return digits;
};
const lowestDigit = (mask) => 31 - Math.clz32(mask & -mask);

// ---------- 盤の形（行・列・枠） ----------

const geometryCache = new Map();
export function geometry(puzzle) {
    const { size, boxWidth, boxHeight } = puzzle;
    const key = `${size}:${boxWidth}:${boxHeight}`;
    if (geometryCache.has(key)) return geometryCache.get(key);
    const n = size * size;
    const units = [];  // { kind: 'row'|'col'|'box', index, cells }
    for (let r = 0; r < size; r++) units.push({ kind: 'row', index: r, cells: Array.from({ length: size }, (_, c) => r * size + c) });
    for (let c = 0; c < size; c++) units.push({ kind: 'col', index: c, cells: Array.from({ length: size }, (_, r) => r * size + c) });
    const boxesPerRow = size / boxWidth;
    for (let b = 0; b < size; b++) {
        const top = Math.floor(b / boxesPerRow) * boxHeight;
        const left = (b % boxesPerRow) * boxWidth;
        const cells = [];
        for (let r = 0; r < boxHeight; r++) for (let c = 0; c < boxWidth; c++) cells.push((top + r) * size + left + c);
        units.push({ kind: 'box', index: b, cells });
    }
    const boxOf = (cell) => Math.floor(Math.floor(cell / size) / boxHeight) * boxesPerRow + Math.floor((cell % size) / boxWidth);
    const unitsOf = Array.from({ length: n }, (_, i) => [Math.floor(i / size), size + (i % size), 2 * size + boxOf(i)]);
    const peers = Array.from({ length: n }, (_, i) => {
        const set = new Set();
        unitsOf[i].forEach(u => units[u].cells.forEach(cell => { if (cell !== i) set.add(cell); }));
        return [...set];
    });
    const geo = { size, n, boxesPerRow, boxRows: size / boxHeight, full: (1 << (size + 1)) - 2, total: (size * (size + 1)) / 2, units, unitsOf, peers, boxOf };
    geometryCache.set(key, geo);
    return geo;
}

// 最初からある数字と書いた数字を合わせた盤
export const filledGrid = (puzzle, values) => puzzle.givens.map((g, i) => g || values[i] || 0);

// マスごとの、ケージの番号
const cageIndexCache = new WeakMap();
export function cageIndex(puzzle) {
    let found = cageIndexCache.get(puzzle);
    if (!found) {
        found = new Array(puzzle.size * puzzle.size).fill(-1);
        puzzle.cages.forEach((cage, k) => cage.cells.forEach(cell => { found[cell] = k; }));
        cageIndexCache.set(puzzle, found);
    }
    return found;
}

// 隣りあうマス（上下左右）
export const neighborsOf = (size, cell) => {
    const out = [];
    const r = Math.floor(cell / size);
    const c = cell % size;
    if (r > 0) out.push(cell - size);
    if (c > 0) out.push(cell - 1);
    if (c < size - 1) out.push(cell + 1);
    if (r < size - 1) out.push(cell + size);
    return out;
};

// ---------- 合計と個数から決まる、数字の組み合わせ ----------

// COMBOS[size][k][sum]：1〜size の中から異なる k 個を選んで合計が sum になる組み合わせ（ビットの配列）
const comboCache = new Map();
export function combosOf(size) {
    if (comboCache.has(size)) return comboCache.get(size);
    const max = (size * (size + 1)) / 2;
    const table = Array.from({ length: size + 1 }, () => Array.from({ length: max + 1 }, () => []));
    const walk = (from, count, sum, mask) => {
        table[count][sum].push(mask);
        for (let d = from; d <= size; d++) walk(d + 1, count + 1, sum + d, mask | bitOf(d));
    };
    walk(1, 0, 0, 0);
    comboCache.set(size, table);
    return table;
}
const comboList = (table, k, sum) => (k >= 0 && k < table.length && sum >= 0 && sum < table[k].length ? table[k][sum] : []);

// マスの数字の並びから出る、ケージの角の値
export function cageValue(grid, cells, op) {
    if (op === '-') return Math.abs(grid[cells[0]] - grid[cells[1]]);
    return cells.reduce((v, c) => (op === '*' ? v * grid[c] : v + grid[c]), op === '*' ? 1 : 0);
}

// ケージの数字の組（ビット）のうち、角の値に合うもの全部
const opCache = new Map();
export function cageCombos(size, cage) {
    const k = cage.cells.length;
    if (!cage.op) return comboList(combosOf(size), k, cage.sum);
    const key = `${size}:${cage.op}:${k}:${cage.sum}`;
    if (!opCache.has(key)) {
        const all = combosOf(size)[k].flat();
        opCache.set(key, all.filter(mask => cageValue(digitsOf(mask), digitsOf(mask).map((_, i) => i), cage.op) === cage.sum));
    }
    return opCache.get(key);
}

// 角に出す文字と、文に書く呼び方
export const cageLabel = (cage) => `${cage.op === '-' ? '−' : cage.op === '*' ? '×' : ''}${cage.sum}`;
export const cageKind = (cage) => (cage.op === '-' ? '差' : cage.op === '*' ? '積' : '合計');

// ---------- 解の数え上げ（探索） ----------

// 解の数（limit まで）と、見つけた解（数字の盤）。探索の回数が nodeLimit を超えたら aborted: true で打ち切る
export function countSolutions(puzzle, limit = 2, { nodeLimit = Infinity, grid = puzzle.givens } = {}) {
    const geo = geometry(puzzle);
    const { size, n, full } = geo;
    const table = combosOf(size);
    const cages = puzzle.cages;
    const owner = cageIndex(puzzle);
    const cells = grid.slice();
    const rowMask = new Int32Array(size);
    const colMask = new Int32Array(size);
    const boxMask = new Int32Array(size);
    const rem = new Int32Array(cages.length);
    const left = new Int32Array(cages.length);
    const used = new Int32Array(cages.length);
    const allowed = new Int32Array(cages.length);
    cages.forEach((cage, k) => { rem[k] = cage.sum; left[k] = cage.cells.length; });
    // ケージの残りに入りうる数字（残りの合計と個数から決まる組み合わせの和集合）
    const opCombos = cages.map(cage => (cage.op ? cageCombos(size, cage) : null));
    const allowedOf = (k) => {
        let mask = 0;
        if (opCombos[k]) {
            for (const combo of opCombos[k]) if ((combo & used[k]) === used[k]) mask |= combo & ~used[k];
            return mask;
        }
        for (const combo of comboList(table, left[k], rem[k])) if (!(combo & used[k])) mask |= combo;
        return mask;
    };
    for (let i = 0; i < n; i++) {
        const d = cells[i];
        if (!d) continue;
        const [r, c, b] = geo.unitsOf[i];
        const bit = bitOf(d);
        const k = owner[i];
        if ((rowMask[r] | colMask[c - size] | boxMask[b - 2 * size]) & bit || used[k] & bit) return { count: 0, grid: null, second: null, aborted: false };
        rowMask[r] |= bit;
        colMask[c - size] |= bit;
        boxMask[b - 2 * size] |= bit;
        rem[k] -= d;
        left[k]--;
        used[k] |= bit;
    }
    for (let k = 0; k < cages.length; k++) {
        if (cages[k].op) {
            if (left[k] === 0 && !opCombos[k].includes(used[k])) return { count: 0, grid: null, second: null, aborted: false };
        } else if (left[k] === 0 && rem[k] !== 0) return { count: 0, grid: null, second: null, aborted: false };
        allowed[k] = allowedOf(k);
        if (left[k] > 0 && !allowed[k]) return { count: 0, grid: null, second: null, aborted: false };
    }
    let count = 0;
    let first = null;
    let second = null;
    let nodes = 0;
    let aborted = false;
    const search = () => {
        if (++nodes > nodeLimit) {
            aborted = true;
            return true;
        }
        // 候補がいちばん少ない空きマスから
        let best = -1;
        let bestMask = 0;
        let bestCount = size + 1;
        for (let i = 0; i < n; i++) {
            if (cells[i]) continue;
            const [r, c, b] = geo.unitsOf[i];
            const mask = full & ~(rowMask[r] | colMask[c - size] | boxMask[b - 2 * size]) & allowed[owner[i]];
            const k = bitCount(mask);
            if (k < bestCount) {
                best = i;
                bestMask = mask;
                bestCount = k;
                if (k <= 1) break;
            }
        }
        if (best < 0) {
            count++;
            if (!first) first = cells.slice();
            else if (!second) second = cells.slice();
            return count >= limit;
        }
        const [r, c, b] = geo.unitsOf[best];
        const k = owner[best];
        for (let mask = bestMask; mask; mask &= mask - 1) {
            const d = lowestDigit(mask);
            const bit = bitOf(d);
            const savedAllowed = allowed[k];
            cells[best] = d;
            rowMask[r] |= bit;
            colMask[c - size] |= bit;
            boxMask[b - 2 * size] |= bit;
            rem[k] -= d;
            left[k]--;
            used[k] |= bit;
            allowed[k] = allowedOf(k);
            const stop = search();
            allowed[k] = savedAllowed;
            used[k] &= ~bit;
            left[k]++;
            rem[k] += d;
            rowMask[r] &= ~bit;
            colMask[c - size] &= ~bit;
            boxMask[b - 2 * size] &= ~bit;
            cells[best] = 0;
            if (stop) return true;
        }
        return false;
    };
    search();
    return { count, grid: first, second, aborted };
}

// ---------- 理屈で解く（ヒント） ----------
//
// 盤（数字の入った所）から、次に決まる数字を1つ、理由つきで探す。使う理屈は、次の順：
//   1. 候補が1つしかないマス（候補 ＝ 同じ行・列・枠にない数字 ∩ ケージの合計から入りうる数字）
//   2. 行・列・枠の中で、ある数字が入れるマスが1つだけ
//   3. ケージの合計から「かならず入る数字」があり、それが入れるマスが1つだけ
//   4. 行や列（枠）の合計は 45。ケージが丸ごと入る分と、はみ出す分の差から、1マスだけ決まる

// 各マスの、同じ行・列・枠にある数字（ビット）
const peerDigits = (geo, grid) => grid.map((d, i) => {
    if (d) return 0;
    let used = 0;
    for (const p of geo.peers[i]) if (grid[p]) used |= bitOf(grid[p]);
    return used;
});

// ケージごとの、いまの様子（置いた数字・残りの個数と合計・合計から可能な組み合わせ）
export function cageStates(puzzle, grid) {
    const geo = geometry(puzzle);
    const table = combosOf(puzzle.size);
    const blocked = peerDigits(geo, grid);
    return puzzle.cages.map((cage, k) => {
        let used = 0;
        let placed = 0;
        let unionCand = 0;
        const empties = [];
        for (const cell of cage.cells) {
            if (grid[cell]) {
                used |= bitOf(grid[cell]);
                placed += grid[cell];
            } else {
                empties.push(cell);
                unionCand |= geo.full & ~blocked[cell];
            }
        }
        const rem = cage.sum - placed;
        // 差・積のケージの combos は、空きに入る数字の組
        const rest = !empties.length ? []
            : cage.op ? cageCombos(puzzle.size, cage).filter(combo => (combo & used) === used).map(combo => combo & ~used)
                : comboList(table, empties.length, rem).filter(combo => !(combo & used));
        const combos = rest.filter(combo => !(combo & ~unionCand));
        let allowed = 0;
        combos.forEach(combo => { allowed |= combo; });
        let must = combos.length ? combos[0] : 0;
        combos.forEach(combo => { must &= combo; });
        return { index: k, cage, used, rem, empties, combos, allowed, must };
    });
}

// 組み合わせの文：{1,5}か{2,4}
export function combosText(combos, limit = 6) {
    const shown = combos.slice(0, limit).map(combo => `{${digitsOf(combo).join(',')}}`);
    return shown.join('か') + (combos.length > limit ? `など（${combos.length}通り）` : '');
}

const cageText = (puzzle, state) => {
    const total = state.cage.cells.length;
    const rest = state.empties.length;
    if (state.cage.op) return `${cageKind(state.cage)}が${state.cage.sum}の${total}マスのケージ${rest === total ? '' : `（のこり${rest}マス）`}`;
    return rest === total
        ? `合計${state.cage.sum}の${total}マスのケージ`
        : `合計${state.cage.sum}の${total}マスのケージ（のこり${rest}マスで合計${state.rem}）`;
};

// 行・列・枠の名前
export function unitName(geo, unit) {
    if (unit.kind === 'row') return `上から${unit.index + 1}行目`;
    if (unit.kind === 'col') return `左から${unit.index + 1}列目`;
    return boxName(geo, unit.index);
}
function boxName(geo, index) {
    const across = geo.boxesPerRow;
    const down = geo.boxRows;
    const r = Math.floor(index / across);
    const c = index % across;
    const rowName = down === 3 ? ['上', '中', '下'][r] : ['上', '下'][r];
    const colName = across === 3 ? ['左', '中', '右'][c] : ['左', '右'][c];
    return `${rowName}${colName}の枠`;
}

// 行や列の続き（1〜長さ上限本）と枠。合計を調べる範囲
function regionsOf(puzzle) {
    const geo = geometry(puzzle);
    const { size } = geo;
    const regions = [];
    const maxRun = Math.min(4, size - 1);
    for (const kind of ['row', 'col']) {
        for (let len = 1; len <= maxRun; len++) {
            for (let start = 0; start + len <= size; start++) {
                const cells = [];
                for (let k = start; k < start + len; k++) cells.push(...geo.units[(kind === 'row' ? 0 : size) + k].cells);
                const word = kind === 'row' ? '行目' : '列目';
                const head = kind === 'row' ? '上から' : '左から';
                regions.push({ cells, total: geo.total * len, label: len === 1 ? `${head}${start + 1}${word}` : `${head}${start + 1}〜${start + len}${word}（${len}${kind === 'row' ? '行' : '列'}分）` });
            }
        }
    }
    for (let b = 0; b < size; b++) regions.push({ cells: geo.units[2 * size + b].cells, total: geo.total, label: boxName(geo, b) });
    return regions;
}

// 理屈1〜4で決まる数字を1つ探す。見つからなければ null
// 戻り値 { cell, value, kind: 'naked'|'hidden'|'cage-must'|'innie'|'outie', message, ... }
export function nextDeduction(puzzle, grid) {
    const geo = geometry(puzzle);
    const { size, n } = geo;
    const owner = cageIndex(puzzle);
    const blocked = peerDigits(geo, grid);
    const states = cageStates(puzzle, grid);
    const cand = grid.map((d, i) => (d ? 0 : geo.full & ~blocked[i] & states[owner[i]].allowed));

    // 1. 候補が1つ
    // ケージの最後の1マスは、合計から決まる（ほかのマスの合計をひく）
    for (let i = 0; i < n; i++) {
        if (grid[i] || bitCount(cand[i]) !== 1) continue;
        const value = lowestDigit(cand[i]);
        const state = states[owner[i]];
        let message;
        if (!state.cage.op && state.empties.length === 1 && state.empties[0] === i && state.cage.cells.length > 1) {
            const others = state.cage.sum - value;
            message = `このケージは合計${state.cage.sum}で、ほかのマスの合計が${others}なので、このマスは ${state.cage.sum} − ${others} ＝ ${value} です`;
        } else {
            const peers = digitsOf(blocked[i] & state.allowed);
            const peerPart = peers.length ? `同じ行・列・枠に ${peers.join('・')} があり、` : '';
            message = `${cageText(puzzle, state)}は ${combosText(state.combos)}。${peerPart}だからこのマスは ${value} しか入りません`;
        }
        return { cell: i, value, kind: 'naked', message };
    }

    // 2. 行・列・枠の中で、その数字が入れるのがこのマスだけ
    for (const unit of geo.units) {
        let present = 0;
        for (const cell of unit.cells) if (grid[cell]) present |= bitOf(grid[cell]);
        for (let d = 1; d <= size; d++) {
            if (present & bitOf(d)) continue;
            let only = -1;
            let many = false;
            for (const cell of unit.cells) {
                if (!grid[cell] && cand[cell] & bitOf(d)) {
                    if (only >= 0) { many = true; break; }
                    only = cell;
                }
            }
            if (many || only < 0) continue;
            const viaCage = unit.cells.some(cell => !grid[cell] && cell !== only && ((geo.full & ~blocked[cell]) & bitOf(d)) && !(states[owner[cell]].allowed & bitOf(d)));
            const why = viaCage ? `同じ行・列・枠にあるか、ケージの合計から ${d} が入りません` : `同じ行・列・枠に ${d} があるので入りません`;
            return { cell: only, value: d, kind: 'hidden', unit, message: `${unitName(geo, unit)}で ${d} が入れるのは、このマスだけです（ほかのマスは、${why}）` };
        }
    }

    // 3. ケージの合計から、かならず入る数字
    for (const state of states) {
        for (const d of digitsOf(state.must)) {
            const spots = state.empties.filter(cell => cand[cell] & bitOf(d));
            if (spots.length === 1) {
                return {
                    cell: spots[0], value: d, kind: 'cage-must',
                    message: `${cageText(puzzle, state)}は ${combosText(state.combos)} のどれかで、どれにも ${d} が入ります。${d} が入れるのは、このマスだけです`
                };
            }
        }
    }

    // 4. 行や列（枠）の合計は決まっている：ケージが丸ごと入る分・はみ出す分から、1マスだけ決まる
    for (const region of regionsOf(puzzle)) {
        const inRegion = new Set(region.cells);
        const inside = [];       // 丸ごと入るケージ
        const touching = [];     // 少しでも重なるケージ
        for (const cage of puzzle.cages) {
            const overlap = cage.cells.filter(cell => inRegion.has(cell)).length;
            if (!overlap) continue;
            touching.push(cage);
            if (overlap === cage.cells.length && !cage.op) inside.push(cage);
        }
        const insideCells = new Set(inside.flatMap(cage => cage.cells));
        // 丸ごと入るケージにおおわれない残りのマス（空きが1つだけなら、そのマスは合計から決まる）
        const rest = region.cells.filter(cell => !insideCells.has(cell));
        const restEmpty = rest.filter(cell => !grid[cell]);
        if (rest.length && restEmpty.length === 1) {
            const known = inside.reduce((sum, cage) => sum + cage.sum, 0) + rest.reduce((sum, cell) => sum + grid[cell], 0);
            const value = region.total - known;
            const cell = restEmpty[0];
            if (value >= 1 && value <= size && cand[cell] & bitOf(value)) {
                return {
                    cell, value, kind: 'innie',
                    message: `${region.label}の数字は、ぜんぶ足すと ${region.total} です。ケージで合計がわかる分と、入っている数字で ${known} なので、のこりのこのマスは ${region.total} − ${known} ＝ ${value} です`
                };
            }
        }
        // 重なるケージ全体からはみ出すマス（空きが1つだけなら、そのマスは合計の差から決まる）
        const touchCells = new Set(touching.flatMap(cage => cage.cells));
        const outside = [...touchCells].filter(cell => !inRegion.has(cell));
        const outsideEmpty = outside.filter(cell => !grid[cell]);
        if (outside.length && outsideEmpty.length === 1 && !touching.some(cage => cage.op)) {
            const sum = touching.reduce((s, cage) => s + cage.sum, 0);
            const known = outside.reduce((s, cell) => s + grid[cell], 0);
            const value = sum - region.total - known;
            const cell = outsideEmpty[0];
            if (value >= 1 && value <= size && cand[cell] & bitOf(value)) {
                return {
                    cell, value, kind: 'outie',
                    message: `${region.label}（合計 ${region.total}）をおおうケージの合計は ${sum} で、はみ出した分だけ多いので、はみ出したこのマスは ${sum} − ${region.total}${known ? ` − ${known}` : ''} ＝ ${value} です`
                };
            }
        }
    }
    return null;
}

// ---------- 問題を作る ----------

// 数独の完成した盤をでたらめに作る（候補をシャッフルして深さ優先で埋める）
export function randomSolvedGrid(spec, random) {
    const geo = geometry(spec);
    const { size, n, full } = geo;
    const cells = new Array(n).fill(0);
    const rowMask = new Int32Array(size);
    const colMask = new Int32Array(size);
    const boxMask = new Int32Array(size);
    const fill = (i) => {
        if (i === n) return true;
        const [r, c, b] = geo.unitsOf[i];
        const digits = shuffle(digitsOf(full & ~(rowMask[r] | colMask[c - size] | boxMask[b - 2 * size])), random);
        for (const d of digits) {
            const bit = bitOf(d);
            cells[i] = d;
            rowMask[r] |= bit;
            colMask[c - size] |= bit;
            boxMask[b - 2 * size] |= bit;
            if (fill(i + 1)) return true;
            rowMask[r] &= ~bit;
            colMask[c - size] &= ~bit;
            boxMask[b - 2 * size] &= ~bit;
        }
        cells[i] = 0;
        return false;
    };
    fill(0);
    return cells;
}

const pickSize = (spec, random) => {
    const total = spec.weights.reduce((a, b) => a + b, 0);
    let x = random() * total;
    for (let k = 0; k < spec.weights.length; k++) {
        x -= spec.weights[k];
        if (x < 0) return k + 2;
    }
    return 2;
};

// cellSet（マスの集合）を、答えの数字が重ならない連結なケージに分ける。単独のマスが残ったら、隣のケージに足す（できなければ null）
function partition(spec, answer, cellSet, random, forbidden = new Set()) {
    const { size, maxCage } = spec;
    const owner = new Map();
    const groups = [];
    const order = shuffle([...cellSet], random);
    for (const start of order) {
        if (owner.has(start)) continue;
        const target = pickSize(spec, random);
        const group = [start];
        let digits = bitOf(answer[start]);
        owner.set(start, groups.length);
        while (group.length < target) {
            const frontier = [];
            for (const cell of group) {
                for (const nb of neighborsOf(size, cell)) {
                    if (cellSet.has(nb) && !owner.has(nb) && !(digits & bitOf(answer[nb])) && !forbidden.has(nb)) frontier.push(nb);
                }
            }
            if (!frontier.length) break;
            const next = frontier[Math.floor(random() * frontier.length)];
            group.push(next);
            digits |= bitOf(answer[next]);
            owner.set(next, groups.length);
        }
        groups.push(group);
    }
    // 単独のマスを、隣のケージに足す
    for (let g = 0; g < groups.length; g++) {
        if (groups[g].length !== 1) continue;
        const cell = groups[g][0];
        const options = neighborsOf(size, cell)
            .filter(nb => owner.has(nb) && owner.get(nb) !== g)
            .map(nb => owner.get(nb))
            .filter(other => groups[other].length < maxCage && !groups[other].some(c => answer[c] === answer[cell]));
        if (!options.length) return null;
        // いちばん小さいケージに足す
        options.sort((a, b) => groups[a].length - groups[b].length);
        const target = options[Math.floor(random() * Math.min(2, options.length))];
        groups[target].push(cell);
        owner.set(cell, target);
        groups[g] = [];
    }
    return groups.filter(group => group.length);
}

// ケージの計算（ops は、まとまりの配列から '-'・'*' を引く。なければ合計）
function pickOp(cells, random) {
    if (cells.length > 3 || random() >= OP_RATE) return undefined;
    return cells.length === 2 && random() < 0.5 ? '-' : '*';
}
const buildPuzzle = (spec, givens, groups, answer, ops) => ({
    size: spec.size,
    boxWidth: spec.boxWidth,
    boxHeight: spec.boxHeight,
    givens: givens.slice(),
    cages: groups.map(cells => {
        const op = ops.get(cells);
        const sorted = cells.slice().sort((a, b) => a - b);
        return { cells: sorted, sum: cageValue(answer, sorted, op), ...(op ? { op } : {}) };
    })
});

// 2つ目の解 alt を壊すように、ケージを組み替える（alt が成り立たなくなる組み替えだけを採る）。組み替えられたら true
function repair(spec, answer, groups, alt, givens, random, ops) {
    const { size } = spec;
    const differing = [];
    for (let i = 0; i < answer.length; i++) if (alt[i] !== answer[i]) differing.push(i);
    const ownerOf = new Map();
    groups.forEach((cells, g) => cells.forEach(cell => ownerOf.set(cell, g)));
    for (let attempt = 0; attempt < 24; attempt++) {
        const focus = differing[Math.floor(random() * differing.length)];
        const g1 = ownerOf.get(focus);
        const merged = new Set(groups[g1]);
        // 隣のケージを1つか2つ、いっしょにほどく
        const rounds = 1 + Math.floor(random() * 2);
        const touched = [g1];
        for (let k = 0; k < rounds; k++) {
            const around = [];
            for (const cell of merged) for (const nb of neighborsOf(size, cell)) if (!merged.has(nb)) around.push(nb);
            if (!around.length) break;
            const g2 = ownerOf.get(around[Math.floor(random() * around.length)]);
            if (touched.includes(g2)) continue;
            touched.push(g2);
            groups[g2].forEach(cell => merged.add(cell));
        }
        const fresh = partition(spec, answer, merged, random);
        if (!fresh) continue;
        if (spec.ops) fresh.forEach(cells => ops.set(cells, pickOp(cells, random)));
        // alt がどれかの新しいケージで成り立たなければ、alt は壊れた
        const breaks = fresh.some(cells => {
            if (cageValue(alt, cells, ops.get(cells)) !== cageValue(answer, cells, ops.get(cells))) return true;
            let seen = 0;
            return cells.some(cell => {
                if (seen & bitOf(alt[cell])) return true;
                seen |= bitOf(alt[cell]);
                return false;
            });
        });
        if (!breaks) continue;
        const kept = groups.filter((_, g) => !touched.includes(g));
        groups.length = 0;
        groups.push(...kept, ...fresh);
        return true;
    }
    return false;
}

const NODE_LIMIT = 15000;
const REPAIR_LIMIT = 60;

// 1つの完成した盤から、解が1つの問題を作る（作れなければ null）
function tryMake(spec, random) {
    const n = spec.size * spec.size;
    const answer = randomSolvedGrid(spec, random);
    const givenCells = shuffle(Array.from({ length: n }, (_, i) => i), random).slice(0, spec.givens);
    const givens = new Array(n).fill(0);
    givenCells.forEach(i => { givens[i] = answer[i]; });
    const groups = partition(spec, answer, new Set(Array.from({ length: n }, (_, i) => i)), random);
    if (!groups) return null;
    const ops = new Map();
    if (spec.ops) groups.forEach(cells => ops.set(cells, pickOp(cells, random)));
    for (let round = 0; round <= REPAIR_LIMIT; round++) {
        const puzzle = buildPuzzle(spec, givens, groups, answer, ops);
        const result = countSolutions(puzzle, 2, { nodeLimit: NODE_LIMIT });
        if (result.aborted) return null;
        if (result.count === 1) return puzzle;
        const alt = result.grid.some((d, i) => d !== answer[i]) ? result.grid : result.second;
        if (!repair(spec, answer, groups, alt, givens, random, ops)) return null;
    }
    return null;
}

export function generate(seed, difficulty = 'normal') {
    const specs = { six: SIX_SPECS, mix: MIX_SPECS }[variantOfSeed(seed)] ?? SPECS;
    const spec = specs[difficulty] ?? specs.normal;
    const random = createRandom(((Number(seed) || 0) ^ Math.imul(spec.size * 31 + spec.givens, 0x9E3779B1)) >>> 0);
    for (let attempt = 0; attempt < 200; attempt++) {
        const puzzle = tryMake(spec, random);
        if (puzzle) return puzzle;
    }
    throw new Error('キラーナンプレの問題を作れませんでした');
}

// 差・積のケージが、もう合わないか（全部埋まって値がちがう。積は、途中で割り切れなくなった時も）
export function cageBroken(grid, cage) {
    if (cage.cells.every(c => grid[c])) return cageValue(grid, cage.cells, cage.op) !== cage.sum;
    return cage.op === '*' && cage.sum % cage.cells.reduce((v, c) => v * (grid[c] || 1), 1) !== 0;
}

// 赤くなった理由を1つ、盤の下に出す短い文にする（理由がなければ空の文字列）。grid は、盤の数字
export function errorReason(puzzle, grid) {
    const twice = (cells) => {
        const seen = new Set();
        for (const cell of cells) {
            const d = grid[cell];
            if (!d) continue;
            if (seen.has(d)) return d;
            seen.add(d);
        }
        return 0;
    };
    for (const unit of geometry(puzzle).units) {
        const d = twice(unit.cells);
        if (d) return `同じ${{ row: '行', col: '列', box: '枠' }[unit.kind]}に ${d} が2つあります`;
    }
    for (const cage of puzzle.cages) {
        const d = twice(cage.cells);
        if (d) return `同じケージに ${d} が2つあります`;
    }
    for (const cage of puzzle.cages) {
        if (cage.op) {
            if (cageBroken(grid, cage)) return `ケージの${cageKind(cage)} ${cage.sum} になりません`;
            continue;
        }
        const sum = cage.cells.reduce((s, c) => s + grid[c], 0);
        if (sum > cage.sum) return `ケージの合計 ${cage.sum} を超えています（いま ${sum}）`;
        if (sum !== cage.sum && cage.cells.every(c => grid[c])) return `ケージの合計が ${cage.sum} になりません（いま ${sum}）`;
    }
    return '';
}

// 埋まりきっていないケージの、合計の続きの文。のこりのマスには、少なくとも 1＋2＋… が入る
export function restText(target, sum, rest) {
    if (sum > target) return `いま ${sum} で、${target} を超えています`;
    if (target - sum < (rest * (rest + 1)) / 2) return `いま ${sum}、のこり ${rest} マスに入れると ${target} を超えます`;
    return `いま ${sum}、のこり ${rest} マスで ${target - sum} です`;
}
