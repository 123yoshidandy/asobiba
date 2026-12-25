// games/sudoku からコピーしたファイル。ここでは直さず、games/sudoku で直してから同期する
/**
 * 数独のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ size, boxWidth, boxHeight, givens: [0|1..size …] }（最初からある数字。0 は空き。左上から行ごと）
 * 状態：{ values: [0|1..size …], notes: [ビット …] }（values は書いた数字で、最初からある数字のマスは 0 のまま。notes はメモの数字（1 << 数字））
 * 入力：{ type: 'set', cell, value }（数字を書く。value 0 で消す。どちらもそのマスのメモは消える）
 *       { type: 'note', cell, value }（メモの数字を付け外しする。数字を書いたマスには付けない）
 *
 * 盤の種類（ふつうの問題には項目を付けない）
 *   variant: 'diagonal'（対角線）：2本の対角線にも、同じ数字が1つずつ
 *   variant: 'jigsaw'（ジグソー）：ブロックの代わりに、形の違う組。regions はマスごとの組の番号（0〜size-1）
 *   variant: 'greater'（大小）：ブロックの中のとなり合う2マスに、大小の印。signs は [大きいマス, 小さいマス] の一覧
 *   variant: 'arrow'（矢印の合計）：丸のマスの数字は、矢印が通るマスの数字の合計。arrows は [丸のマス, 通るマス…] の一覧
 *   variant: 'thermo'（温度計）：温度計の根元から先へ、数字が大きくなる。thermos は [根元のマス, 次のマス…] の一覧
 *   variant: 'twin'・'ring'（つながった盤）：9×9 の盤が2つ・4つ、角のブロックを共有する。boards は盤の左上の [行, 列]。
 *            マスは使う所だけに番号を振る（givens・values は、行ごと・左から並べた、使うマスの数の長さ）
 *   variant: 'knight'（桂馬）：桂馬の動きで届く2マスにも、同じ数字を置かない（まとまりではないので、peers と knight に入れる）
 *   variant: 'sandwich'（サンドイッチ）：盤の外の数字は、その行・列の 1 と最大の数字（9。6×6 は 6）の間にある数字の合計。
 *            sandwich は { rows: [行ごとの合計], cols: [列ごとの合計] }
 *   variant: 'nonconsecutive'（非連続）：たて・よこにとなり合うマスに、1つ違いの数字を置かない
 *   variant: 'hyper'（ハイパー）：色の付いた4つの 3×3 の枠にも、同じ数字が1つずつ。9×9 だけ（やさしいも 9×9）
 *   variant: 'xv'（XV）：たて・よこにとなり合う2マスの合計が 5 なら V、10 なら X。xv は [マス, マス, 'V'|'X'] の一覧（印のない所は、5 にも 10 にもならない）
 *   variant: 'kropki'（クロプキ）：となり合う2マスが1違いなら白丸、片方が他方の2倍なら黒丸。dots は [マス, マス, 'w'|'b'] の一覧（印のない所は、どちらでもない。1と2の間はどちらでもよい）
 *   variant: 'parity'（偶奇）：parity はマスごとの印（0 なし・1 丸＝奇数・2 四角＝偶数）
 * どの種類を作るかはシードで決まる（variantSeed）。2^40 より小さいシードは、ふつうの問題
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const VARIANTS = ['standard', 'diagonal', 'jigsaw', 'greater', 'arrow', 'twin', 'ring', 'thermo', 'knight', 'sandwich', 'nonconsecutive', 'hyper', 'xv', 'kropki', 'parity'];
// シードの置き場：ふだんの乱数のシード（2^32 未満）とは重ならない所。乱数に使うのは下の32ビットだけ
const VARIANT_BASE = { diagonal: 2 ** 40, jigsaw: 2 ** 41, greater: 2 ** 42, arrow: 2 ** 43, twin: 2 ** 44, ring: 2 ** 45, thermo: 2 ** 46, knight: 2 ** 47, sandwich: 2 ** 48, nonconsecutive: 2 ** 49, hyper: 2 ** 50,
    // 2^53 からは整数を正しく持てないので、2^51 の中を 2^40 ずつに分ける
    xv: 2 ** 51, kropki: 2 ** 51 + 2 ** 40, parity: 2 ** 51 + 2 ** 41 };
export const variantSeed = (variant, seed) => (VARIANT_BASE[variant] ?? 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (seed >= VARIANT_BASE.parity ? 'parity' : seed >= VARIANT_BASE.kropki ? 'kropki' : seed >= VARIANT_BASE.xv ? 'xv' : seed >= VARIANT_BASE.hyper ? 'hyper' : seed >= VARIANT_BASE.nonconsecutive ? 'nonconsecutive' : seed >= VARIANT_BASE.sandwich ? 'sandwich' : seed >= VARIANT_BASE.knight ? 'knight' : seed >= VARIANT_BASE.thermo ? 'thermo' : seed >= VARIANT_BASE.ring ? 'ring' : seed >= VARIANT_BASE.twin ? 'twin' : seed >= VARIANT_BASE.arrow ? 'arrow' : seed >= VARIANT_BASE.greater ? 'greater' : seed >= VARIANT_BASE.jigsaw ? 'jigsaw' : seed >= VARIANT_BASE.diagonal ? 'diagonal' : 'standard');

// 難しさごとの大きさと作り方（level 1：一つに決まるマスを探すだけで解ける。level 2：候補をしぼる理屈も使う）
export const SPECS = {
    easy: { size: 6, boxWidth: 3, boxHeight: 2, level: 1, minGivens: 0 },
    normal: { size: 9, boxWidth: 3, boxHeight: 3, level: 1, minGivens: 30 },
    hard: { size: 9, boxWidth: 3, boxHeight: 3, level: 2, minGivens: 0, needsLevel2: true }
};

// ハイパーは 9×9 だけ。やさしいは、最初の数字を多く残す
const HYPER_SPECS = {
    easy: { ...SPECS.normal, minGivens: 42 },
    normal: SPECS.normal,
    hard: SPECS.hard
};
// ハイパーの色の枠（左上の [行, 列]）。2〜4行目・6〜8行目と、2〜4列目・6〜8列目の重なり
export const HYPER_WINDOWS = [[1, 1], [1, 5], [5, 1], [5, 5]];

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

// ---------- つながった盤の形 ----------

// 盤の左上の [行, 列]（どれも点対称。抜く数字を点対称の組にできる）
export const LINKED = {
    twin: { boards: [[0, 0], [6, 6]], names: ['左上の盤', '右下の盤'] },
    ring: { boards: [[0, 6], [6, 0], [6, 12], [12, 6]], names: ['上の盤', '左の盤', '右の盤', '下の盤'] }
};

const layoutCache = new Map();
// { width, height, cells: [[行, 列]…], boards: [盤ごとの、81マスの番号（左上から行ごと）] }
export function layoutOf(boards) {
    const key = JSON.stringify(boards);
    if (!layoutCache.has(key)) {
        const height = Math.max(...boards.map(b => b[0])) + 9;
        const width = Math.max(...boards.map(b => b[1])) + 9;
        const inside = (r, c) => boards.some(([top, left]) => r >= top && r < top + 9 && c >= left && c < left + 9);
        const cells = [];
        const ids = new Map();
        for (let r = 0; r < height; r++) {
            for (let c = 0; c < width; c++) {
                if (!inside(r, c)) continue;
                ids.set(r * width + c, cells.length);
                cells.push([r, c]);
            }
        }
        const views = boards.map(([top, left]) => Array.from({ length: 81 }, (_, i) => ids.get((top + Math.floor(i / 9)) * width + left + (i % 9))));
        layoutCache.set(key, { width, height, cells, boards: views });
    }
    return layoutCache.get(key);
}

// つながった盤の行・列・ブロック。共有するブロックは1つのまとまりにする。row・col の index は盤の中の番号、board は盤の番号
function linkedGeometry(puzzle) {
    const { boards, cells } = layoutOf(puzzle.boards);
    const units = [];
    const boxIds = new Map();
    const boxCells = [];
    boards.forEach((view, board) => {
        for (let r = 0; r < 9; r++) units.push({ kind: 'row', index: r, board, cells: view.slice(r * 9, r * 9 + 9) });
        for (let c = 0; c < 9; c++) units.push({ kind: 'col', index: c, board, cells: Array.from({ length: 9 }, (_, r) => view[r * 9 + c]) });
        for (let b = 0; b < 9; b++) {
            const list = Array.from({ length: 9 }, (_, i) => view[(Math.floor(b / 3) * 3 + Math.floor(i / 3)) * 9 + (b % 3) * 3 + (i % 3)]);
            if (!boxIds.has(list[0])) {
                boxIds.set(list[0], boxCells.length);
                boxCells.push({ kind: 'box', index: boxCells.length, board, local: b, cells: list });
            }
        }
    });
    units.push(...boxCells);
    const owner = new Array(cells.length);
    boxCells.forEach(unit => unit.cells.forEach(cell => { owner[cell] = unit.index; }));
    return { n: cells.length, units, boxOf: (cell) => owner[cell] };
}

// ---------- 盤の形（行・列・ブロック・対角線） ----------

const geometryCache = new Map();
export function geometry(puzzle) {
    const { size, boxWidth, boxHeight, variant, regions, boards } = puzzle;
    const key = `${size}:${boxWidth}:${boxHeight}:${variant ?? ''}:${regions ? regions.join('') : ''}:${boards ? boards.join('|') : ''}`;
    if (geometryCache.has(key)) return geometryCache.get(key);
    if (boards) return remember(key, finishGeometry(size, linkedGeometry(puzzle)));
    const n = size * size;
    const units = []; // { kind: 'row'|'col'|'box'|'diag', index, cells }（ジグソーの組も 'box'）
    for (let r = 0; r < size; r++) units.push({ kind: 'row', index: r, cells: Array.from({ length: size }, (_, c) => r * size + c) });
    for (let c = 0; c < size; c++) units.push({ kind: 'col', index: c, cells: Array.from({ length: size }, (_, r) => r * size + c) });
    const boxOf = regions
        ? (cell) => regions[cell]
        : (cell) => Math.floor(Math.floor(cell / size) / boxHeight) * (size / boxWidth) + Math.floor((cell % size) / boxWidth);
    for (let b = 0; b < size; b++) {
        const cells = [];
        for (let i = 0; i < n; i++) if (boxOf(i) === b) cells.push(i);
        units.push({ kind: 'box', index: b, cells });
    }
    if (variant === 'diagonal') {
        units.push({ kind: 'diag', index: 0, cells: Array.from({ length: size }, (_, i) => i * size + i) });
        units.push({ kind: 'diag', index: 1, cells: Array.from({ length: size }, (_, i) => i * size + size - 1 - i) });
    }
    if (variant === 'hyper') {
        HYPER_WINDOWS.forEach(([top, left], index) => units.push({ kind: 'window', index, cells: Array.from({ length: 9 }, (_, i) => (top + Math.floor(i / 3)) * size + left + (i % 3)) }));
    }
    const geo = finishGeometry(size, { n, units, boxOf });
    if (variant === 'knight') addKnight(geo);
    return remember(key, geo);
}

const KNIGHT_STEPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
function addKnight(geo) {
    const { size } = geo;
    geo.knight = geo.peers.map((_, i) => KNIGHT_STEPS
        .map(([dr, dc]) => [Math.floor(i / size) + dr, (i % size) + dc])
        .filter(([r, c]) => r >= 0 && c >= 0 && r < size && c < size)
        .map(([r, c]) => r * size + c));
    geo.peers = geo.peers.map((peers, i) => [...new Set([...peers, ...geo.knight[i]])]);
}

function finishGeometry(size, { n, units, boxOf }) {
    const unitsOf = Array.from({ length: n }, () => []);
    units.forEach((unit, u) => unit.cells.forEach(cell => unitsOf[cell].push(u)));
    const peers = Array.from({ length: n }, (_, i) => {
        const set = new Set();
        unitsOf[i].forEach(u => units[u].cells.forEach(cell => { if (cell !== i) set.add(cell); }));
        return [...set];
    });
    return { size, n, full: ((1 << (size + 1)) - 2), units, unitsOf, peers, boxOf };
}

function remember(key, geo) {
    if (geometryCache.size > 40) geometryCache.delete(geometryCache.keys().next().value);
    geometryCache.set(key, geo);
    return geo;
}

// 最初からある数字と書いた数字を合わせた盤
export const filledGrid = (puzzle, values) => puzzle.givens.map((g, i) => g || values[i] || 0);

// ---------- 大小・矢印・温度計・サンドイッチ・非連続の決まり ----------

const lowOf = (mask) => 31 - Math.clz32(mask & -mask);
const highOf = (mask) => 31 - Math.clz32(mask);
export const hasExtra = (puzzle) => Boolean(puzzle.signs || puzzle.arrows || puzzle.thermos || puzzle.sandwich || puzzle.xv || puzzle.dots || puzzle.parity || puzzle.variant === 'nonconsecutive');

// XV・クロプキ：となり合う2マスの数字 d・e の関係（印の名前。印がなければ ''）
const marksBetween = {
    xv: (d, e) => (d + e === 5 ? ['V'] : d + e === 10 ? ['X'] : []),
    kropki: (d, e) => [...(Math.abs(d - e) === 1 ? ['w'] : []), ...(d === 2 * e || e === 2 * d ? ['b'] : [])]
};
const PARITY_MASK = [-1, 0b1010101010, 0b10101010100]; // 印なし・奇数・偶数

// となり合う2マスごとの [a, b, table]。table[d] は、片方が d のとき、もう片方に置ける数字
const pairCache = new WeakMap();
function markPairs(puzzle) {
    const list = puzzle.xv ?? puzzle.dots;
    if (!pairCache.has(list)) {
        const rule = puzzle.xv ? marksBetween.xv : marksBetween.kropki;
        const tables = new Map();
        const tableOf = (mark) => {
            if (!tables.has(mark)) {
                const table = [0];
                for (let d = 1; d <= puzzle.size; d++) {
                    let mask = 0;
                    for (let e = 1; e <= puzzle.size; e++) {
                        const marks = rule(d, e);
                        if (d !== e && (mark ? marks.includes(mark) : !marks.length)) mask |= bitOf(e);
                    }
                    table[d] = mask;
                }
                tables.set(mark, table);
            }
            return tables.get(mark);
        };
        const marks = new Map(list.map(([a, b, mark]) => [`${a},${b}`, mark]));
        pairCache.set(list, sidePairs(puzzle.size).map(([a, b]) => [a, b, tableOf(marks.get(`${a},${b}`) ?? '')]));
    }
    return pairCache.get(list);
}

// たて・よこにとなり合う2マスの組
const sideCache = new Map();
function sidePairs(size) {
    if (!sideCache.has(size)) {
        const pairs = [];
        for (let i = 0; i < size * size; i++) {
            if (i % size < size - 1) pairs.push([i, i + 1]);
            if (i < size * (size - 1)) pairs.push([i, i + size]);
        }
        sideCache.set(size, pairs);
    }
    return sideCache.get(size);
}

// 両端（1 と最大の数字）の間に入る数字の組を、[何マスか][合計] で引く
const fillingCache = new Map();
function fillings(size) {
    if (!fillingCache.has(size)) {
        const table = Array.from({ length: size - 1 }, () => []);
        const digits = Array.from({ length: size - 2 }, (_, i) => i + 2);
        for (let pick = 0; pick < 1 << digits.length; pick++) {
            let mask = 0;
            let sum = 0;
            let count = 0;
            digits.forEach((d, i) => { if (pick & (1 << i)) { mask |= bitOf(d); sum += d; count++; } });
            (table[count][sum] ??= []).push(mask);
        }
        fillingCache.set(size, table);
    }
    return fillingCache.get(size);
}

// 盤の外の数字がかかる行と列：[マスの並び, 合計]
const sandwichLines = (puzzle) => {
    const { size } = puzzle;
    const at = Array.from({ length: size }, (_, i) => i);
    return [
        ...puzzle.sandwich.rows.map((sum, r) => [at.map(c => r * size + c), sum]),
        ...puzzle.sandwich.cols.map((sum, c) => [at.map(r => r * size + c), sum])
    ];
};

// 1本の行（列）で、合計に合う両端の置き場と間の数字の組を全部試し、マスごとに残れる数字を返す
function sandwichSupport(size, masks, sum) {
    const one = bitOf(1);
    const top = bitOf(size);
    const middle = ((1 << size) - 1) & ~3;
    const support = new Array(size).fill(0);
    for (let p = 0; p < size; p++) {
        for (let q = p + 1; q < size; q++) {
            const forward = Boolean(masks[p] & one && masks[q] & top);
            const backward = Boolean(masks[p] & top && masks[q] & one);
            if (!forward && !backward) continue;
            for (const set of fillings(size)[q - p - 1][sum] ?? []) {
                const rest = middle & ~set;
                let inside = 0;
                let outside = 0;
                let fits = true;
                for (let i = 0; i < size && fits; i++) {
                    if (i === p || i === q) continue;
                    const within = i > p && i < q;
                    const left = masks[i] & (within ? set : rest);
                    if (!left) fits = false;
                    else if (within) inside |= left;
                    else outside |= left;
                }
                if (!fits || inside !== set || outside !== rest) continue;
                for (let i = 0; i < size; i++) {
                    if (i !== p && i !== q) support[i] |= masks[i] & (i > p && i < q ? set : rest);
                }
                if (forward) {
                    support[p] |= one;
                    support[q] |= top;
                }
                if (backward) {
                    support[p] |= top;
                    support[q] |= one;
                }
            }
        }
    }
    return support;
}

// 大小の印・矢印の合計・温度計・外の合計・非連続の決まりから、候補をしぼれなくなるまでしぼる。1つでも減れば true
export function restrict(puzzle, geo, grid, cand) {
    if (!hasExtra(puzzle)) return false;
    const maskOf = (i) => (grid[i] ? bitOf(grid[i]) : cand[i]);
    let changed = false;
    const keep = (i, mask) => {
        if (grid[i] || (cand[i] & mask) === cand[i]) return false;
        cand[i] &= mask;
        changed = true;
        return true;
    };
    if (puzzle.parity) puzzle.parity.forEach((mark, i) => keep(i, PARITY_MASK[mark]));
    for (let again = true; again;) {
        again = false;
        if (puzzle.xv || puzzle.dots) {
            // となりに、印に合う数字が残らない候補は消す
            for (const [a, b, table] of markPairs(puzzle)) {
                for (const [from, to] of [[a, b], [b, a]]) {
                    if (grid[from]) continue;
                    const other = maskOf(to);
                    let left = 0;
                    for (let mask = cand[from]; mask; mask &= mask - 1) {
                        const d = lowOf(mask);
                        if (other & table[d]) left |= bitOf(d);
                    }
                    if (keep(from, left)) again = true;
                }
            }
        }
        for (const [big, small] of puzzle.signs ?? []) {
            const a = maskOf(big);
            const b = maskOf(small);
            if (!a || !b) continue;
            // 大きい側は、小さい側のいちばん小さい数より大きい。小さい側はその逆
            if (keep(big, ~((2 << lowOf(b)) - 1))) again = true;
            if (keep(small, (1 << highOf(a)) - 1)) again = true;
        }
        for (const cells of puzzle.thermos ?? []) {
            // 根元から順に「手前の最小より大きい」、先から順に「次の最大より小さい」
            let low = 0;
            for (const cell of cells) {
                if (keep(cell, ~((2 << low) - 1))) again = true;
                const mask = maskOf(cell) & ~((2 << low) - 1);
                if (!mask) break;
                low = lowOf(mask);
            }
            let high = geo.size + 1;
            for (let i = cells.length - 1; i >= 0; i--) {
                if (keep(cells[i], (1 << high) - 1)) again = true;
                const mask = maskOf(cells[i]) & ((1 << high) - 1);
                if (!mask) break;
                high = highOf(mask);
            }
        }
        for (const [cells, sum] of puzzle.sandwich ? sandwichLines(puzzle) : []) {
            const support = sandwichSupport(geo.size, cells.map(maskOf), sum);
            cells.forEach((cell, i) => { if (keep(cell, support[i])) again = true; });
        }
        if (puzzle.variant === 'nonconsecutive') {
            // となりに「1つ違いでない数字」が残らない候補は消す
            for (const [a, b] of sidePairs(geo.size)) {
                for (const [from, to] of [[a, b], [b, a]]) {
                    if (grid[from]) continue;
                    const other = maskOf(to);
                    let left = 0;
                    for (let mask = cand[from]; mask; mask &= mask - 1) {
                        const d = lowOf(mask);
                        if (other & ~(7 << (d - 1))) left |= bitOf(d);
                    }
                    if (keep(from, left)) again = true;
                }
            }
        }
        for (const cells of puzzle.arrows ?? []) {
            // 合計が合う組み合わせを全部試し（同じ行・列・ブロックのマスは違う数字）、出てきた数字だけ残す
            const [head, ...path] = cells;
            const support = cells.map(() => 0);
            const picked = [];
            const masks = path.map(maskOf);
            const walk = (k, sum) => {
                if (k === path.length) {
                    if (sum > geo.size || !(maskOf(head) & bitOf(sum))) return;
                    if (path.some((cell, j) => picked[j] === sum && geo.peers[head].includes(cell))) return;
                    support[0] |= bitOf(sum);
                    picked.forEach((d, j) => { support[j + 1] |= bitOf(d); });
                    return;
                }
                for (let mask = masks[k]; mask; mask &= mask - 1) {
                    const d = lowOf(mask);
                    if (sum + d > geo.size) break;
                    if (path.some((cell, j) => j < k && picked[j] === d && geo.peers[path[k]].includes(cell))) continue;
                    picked[k] = d;
                    walk(k + 1, sum + d);
                }
            };
            walk(0, 0);
            cells.forEach((cell, i) => { if (keep(cell, support[i])) again = true; });
        }
    }
    return changed;
}

// 書いた数字が大小・矢印・温度計・外の合計・非連続の決まりに反しているマス
export function extraClashes(puzzle, grid) {
    const clash = [];
    if (puzzle.variant === 'knight') {
        geometry(puzzle).knight.forEach((list, i) => list.forEach(p => { if (p > i && grid[i] && grid[i] === grid[p]) clash.push(i, p); }));
    }
    if (puzzle.variant === 'nonconsecutive') {
        for (const [a, b] of sidePairs(puzzle.size)) if (grid[a] && grid[b] && Math.abs(grid[a] - grid[b]) === 1) clash.push(a, b);
    }
    if (puzzle.xv || puzzle.dots) {
        for (const [a, b, table] of markPairs(puzzle)) if (grid[a] && grid[b] && !(table[grid[a]] & bitOf(grid[b]))) clash.push(a, b);
    }
    puzzle.parity?.forEach((mark, i) => { if (grid[i] && !(PARITY_MASK[mark] & bitOf(grid[i]))) clash.push(i); });
    // サンドイッチは、両端と間が全部埋まった行（列）で合計を比べる
    for (const [cells, sum] of puzzle.sandwich ? sandwichLines(puzzle) : []) {
        const ends = [1, puzzle.size].map(d => cells.findIndex(cell => grid[cell] === d));
        if (ends.includes(-1)) continue;
        const span = cells.slice(Math.min(...ends), Math.max(...ends) + 1);
        if (span.every(cell => grid[cell]) && span.slice(1, -1).reduce((total, cell) => total + grid[cell], 0) !== sum) clash.push(...span);
    }
    for (const [big, small] of puzzle.signs ?? []) if (grid[big] && grid[small] && grid[big] <= grid[small]) clash.push(big, small);
    for (const cells of puzzle.thermos ?? []) {
        const filled = cells.filter(cell => grid[cell]);
        for (let i = 1; i < filled.length; i++) if (grid[filled[i]] <= grid[filled[i - 1]]) clash.push(filled[i - 1], filled[i]);
    }
    for (const cells of puzzle.arrows ?? []) {
        const [head, ...path] = cells;
        if (cells.every(cell => grid[cell]) && path.reduce((sum, cell) => sum + grid[cell], 0) !== grid[head]) clash.push(...cells);
    }
    return clash;
}

// 決まりを足した盤の解の数え上げ：マスを1つ決めるたびに、候補をしぼり直す
function countWithExtra(puzzle, geo, grid, limit) {
    let count = 0;
    let first = null;
    if (extraClashes(puzzle, grid).length || geo.units.some(u => {
        const digits = u.cells.map(c => grid[c]).filter(Boolean);
        return new Set(digits).size !== digits.length;
    })) return { count, grid: first };
    const search = (cells, cand) => {
        restrict(puzzle, geo, cells, cand);
        let best = -1;
        for (let i = 0; i < geo.n; i++) {
            if (cells[i]) continue;
            if (!cand[i]) return false;
            if (best < 0 || bitCount(cand[i]) < bitCount(cand[best])) best = i;
        }
        if (best < 0) {
            if (extraClashes(puzzle, cells).length) return false;
            count++;
            first ??= cells.slice();
            return count >= limit;
        }
        for (let mask = cand[best]; mask; mask &= mask - 1) {
            const nextCells = cells.slice();
            const nextCand = cand.slice();
            place(geo, nextCells, nextCand, best, lowestDigit(mask));
            if (search(nextCells, nextCand)) return true;
        }
        return false;
    };
    search(grid.slice(), candidatesOf(geo, grid));
    return { count, grid: first };
}

// ---------- 解の数え上げ ----------

// 解の数（limit まで）と、1つ目の解（数字の盤）
export function countSolutions(puzzle, limit = 2, grid = puzzle.givens) {
    const geo = geometry(puzzle);
    if (hasExtra(puzzle)) return countWithExtra(puzzle, geo, grid, limit);
    const { size, n, full } = geo;
    const cells = grid.slice();
    const used = new Int32Array(geo.units.length); // まとまりごとの、使った数字
    const usedAt = (i) => {
        let mask = 0;
        for (const u of geo.unitsOf[i]) mask |= used[u];
        if (geo.knight) for (const p of geo.knight[i]) if (cells[p]) mask |= bitOf(cells[p]);
        return mask;
    };
    for (let i = 0; i < n; i++) {
        const d = cells[i];
        if (!d) continue;
        const bit = bitOf(d);
        if (usedAt(i) & bit) return { count: 0, grid: null };
        for (const u of geo.unitsOf[i]) used[u] |= bit;
    }
    let count = 0;
    let first = null;
    const search = () => {
        // 候補がいちばん少ない空きマスから
        let best = -1;
        let bestMask = 0;
        let bestCount = size + 1;
        for (let i = 0; i < n; i++) {
            if (cells[i]) continue;
            const mask = full & ~usedAt(i);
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
            return count >= limit;
        }
        for (let mask = bestMask; mask; mask &= mask - 1) {
            const d = lowestDigit(mask);
            const bit = bitOf(d);
            cells[best] = d;
            for (const u of geo.unitsOf[best]) used[u] |= bit;
            const stop = search();
            for (const u of geo.unitsOf[best]) used[u] &= ~bit;
            cells[best] = 0;
            if (stop) return true;
        }
        return false;
    };
    search();
    return { count, grid: first };
}

// ---------- 理屈で解く（問題の難しさの確かめとヒント） ----------

// 盤から、各空きマスの候補（ビット）を求める
export function candidatesOf(geo, grid) {
    return grid.map((d, i) => {
        if (d) return 0;
        let used = 0;
        for (const p of geo.peers[i]) if (grid[p]) used |= bitOf(grid[p]);
        return geo.full & ~used;
    });
}

// 一つに決まるマスを探す：そのマスに入る数字が1つだけ（naked）か、まとまり（行・列・ブロック）の中でその数字が入るマスが1つだけ（hidden）
export function findPlacement(geo, grid, cand) {
    for (let i = 0; i < geo.n; i++) {
        if (!grid[i] && cand[i] && !(cand[i] & (cand[i] - 1))) return { kind: 'naked', cell: i, value: lowestDigit(cand[i]) };
    }
    for (const unit of geo.units) {
        let placed = 0;
        unit.cells.forEach(cell => { if (grid[cell]) placed |= bitOf(grid[cell]); });
        for (let d = 1; d <= geo.size; d++) {
            const bit = bitOf(d);
            if (placed & bit) continue;
            let only = -1;
            let count = 0;
            for (const cell of unit.cells) {
                if (!grid[cell] && (cand[cell] & bit)) {
                    only = cell;
                    if (++count > 1) break;
                }
            }
            if (count === 1) return { kind: 'hidden', cell: only, value: d, unit };
        }
    }
    return null;
}

export function place(geo, grid, cand, cell, value) {
    grid[cell] = value;
    cand[cell] = 0;
    const bit = bitOf(value);
    for (const p of geo.peers[cell]) cand[p] &= ~bit;
}

// 候補をしぼる理屈（ブロックと行・列の重なり、2つの数字の組）。1つでもしぼれたら true
export function eliminate(geo, grid, cand) {
    let changed = false;
    const remove = (cells, mask, keep) => {
        for (const cell of cells) {
            if (keep.includes(cell) || grid[cell] || !(cand[cell] & mask)) continue;
            cand[cell] &= ~mask;
            changed = true;
        }
    };
    const boxes = geo.units.filter(u => u.kind === 'box');
    const lines = geo.units.filter(u => u.kind !== 'box');
    for (let d = 1; d <= geo.size; d++) {
        const bit = bitOf(d);
        // ブロックの中で、その数字の候補が1つの行（列）にそろっていれば、その行（列）のほかのマスから消す
        for (const box of boxes) {
            const spots = box.cells.filter(cell => !grid[cell] && (cand[cell] & bit));
            if (spots.length < 2) continue;
            for (const line of lines) {
                if (spots.every(cell => line.cells.includes(cell))) remove(line.cells, bit, spots);
            }
        }
        // 行（列）の中で、その数字の候補が1つのブロックにそろっていれば、そのブロックのほかのマスから消す
        for (const line of lines) {
            const spots = line.cells.filter(cell => !grid[cell] && (cand[cell] & bit));
            if (spots.length < 2) continue;
            const box = geo.boxOf(spots[0]);
            if (spots.every(cell => geo.boxOf(cell) === box)) remove(boxes[box].cells, bit, spots);
        }
    }
    // 同じまとまりの2マスの候補が、同じ2つの数字だけなら、まとまりのほかのマスからその2つを消す
    for (const unit of geo.units) {
        const pairs = unit.cells.filter(cell => !grid[cell] && bitCount(cand[cell]) === 2);
        for (let a = 0; a < pairs.length; a++) {
            for (let b = a + 1; b < pairs.length; b++) {
                if (cand[pairs[a]] === cand[pairs[b]]) remove(unit.cells, cand[pairs[a]], [pairs[a], pairs[b]]);
            }
        }
    }
    return changed;
}

// ---------- ヒントの理由 ----------
// eliminate と同じ理屈を、1つずつ、根拠と一緒に取り出す（問題作りと難しさの確かめは、上の eliminate を使う）

const spotsOf = (grid, cand, unit, bit) => unit.cells.filter(cell => !grid[cell] && (cand[cell] & bit));
const removals = (grid, cand, cells, mask, keep) => cells.filter(cell => !keep.includes(cell) && !grid[cell] && (cand[cell] & mask));

// 今の候補に対して、しぼり方が成り立つなら { spots（根拠のマス）, removed, mask }、成り立たなければ null
export function applyStep(geo, grid, cand, step) {
    let spots;
    let target;
    let mask = bitOf(step.digit ?? 0);
    if (step.kind === 'pair') {
        mask = step.mask;
        spots = step.cells;
        if (!spots.every(cell => !grid[cell] && bitCount(cand[cell]) === 2 && cand[cell] === mask)) return null;
        target = step.unit.cells;
    } else {
        spots = spotsOf(grid, cand, step.unit, mask);
        if (!spots.length || !spots.every(cell => step.into.cells.includes(cell))) return null;
        target = step.into.cells;
    }
    const removed = removals(grid, cand, target, mask, spots);
    if (!removed.length) return null;
    for (const cell of removed) cand[cell] &= ~mask;
    return { spots, removed, mask };
}

// 今の候補から、1つでも候補が減るしぼり方を1つ（なければ null）。候補は、しぼったあとに書き替える
export function nextElimination(geo, grid, cand) {
    const boxes = geo.units.filter(u => u.kind === 'box');
    const lines = geo.units.filter(u => u.kind !== 'box');
    const tryStep = (step) => {
        const found = applyStep(geo, grid, cand, step);
        return found && { ...step, ...found };
    };
    for (let digit = 1; digit <= geo.size; digit++) {
        const bit = bitOf(digit);
        // ブロックの中で、1つの行（列）にそろっている
        for (const unit of boxes) {
            if (spotsOf(grid, cand, unit, bit).length < 2) continue;
            for (const into of lines) {
                const step = tryStep({ kind: 'pointing', digit, unit, into });
                if (step) return step;
            }
        }
        // 行（列）の中で、1つのブロックにそろっている
        for (const unit of lines) {
            const spots = spotsOf(grid, cand, unit, bit);
            if (spots.length < 2) continue;
            const step = tryStep({ kind: 'claiming', digit, unit, into: boxes[geo.boxOf(spots[0])] });
            if (step) return step;
        }
    }
    for (const unit of geo.units) {
        const pairs = unit.cells.filter(cell => !grid[cell] && bitCount(cand[cell]) === 2);
        for (let a = 0; a < pairs.length; a++) {
            for (let b = a + 1; b < pairs.length; b++) {
                if (cand[pairs[a]] !== cand[pairs[b]]) continue;
                const step = tryStep({ kind: 'pair', unit, cells: [pairs[a], pairs[b]], mask: cand[pairs[a]] });
                if (step) return step;
            }
        }
    }
    return null;
}

// まとまりの中で、その数字が入るマスが1つだけの所を、kinds の順に探す
export function findHidden(geo, grid, cand, kinds = ['box', 'row', 'col', 'diag', 'window']) {
    for (const kind of kinds) {
        for (const unit of geo.units) {
            if (unit.kind !== kind) continue;
            for (let value = 1; value <= geo.size; value++) {
                if (unit.cells.some(cell => grid[cell] === value)) continue;
                const spots = spotsOf(grid, cand, unit, bitOf(value));
                if (spots.length === 1) return { kind: 'hidden', cell: spots[0], value, unit };
            }
        }
    }
    return null;
}

// 理屈だけで最後まで解けるか（解ければ、解は1つに決まっている）
export function solvableByLogic(puzzle, level, grid = puzzle.givens) {
    const geo = geometry(puzzle);
    const cells = grid.slice();
    const cand = candidatesOf(geo, cells);
    let empty = cells.filter(d => !d).length;
    while (empty) {
        restrict(puzzle, geo, cells, cand);
        const step = findPlacement(geo, cells, cand);
        if (step) {
            place(geo, cells, cand, step.cell, step.value);
            empty--;
            continue;
        }
        if (level < 2 || !eliminate(geo, cells, cand)) return false;
    }
    return true;
}

// ---------- 問題を作る ----------

// ルールに合う、数字で埋まった盤（でたらめな順に数字を試す）
function fullGrid(puzzle, random) {
    const geo = geometry(puzzle);
    const grid = new Array(geo.n).fill(0);
    const digits = Array.from({ length: geo.size }, (_, i) => i + 1);
    const fill = (i) => {
        if (i === geo.n) return true;
        let used = 0;
        for (const p of geo.peers[i]) if (grid[p]) used |= bitOf(grid[p]);
        for (const d of shuffle(digits.slice(), random)) {
            if (used & bitOf(d)) continue;
            grid[i] = d;
            if (fill(i + 1)) return true;
        }
        grid[i] = 0;
        return false;
    };
    fill(0);
    return grid;
}

// 埋まった盤に合う大小の印：ブロックの中で、たて・よこにとなり合う全部の組
function signsOf(geo, full) {
    const signs = [];
    const add = (a, b) => { if (geo.boxOf(a) === geo.boxOf(b)) signs.push(full[a] > full[b] ? [a, b] : [b, a]); };
    for (let i = 0; i < geo.n; i++) {
        if (i % geo.size < geo.size - 1) add(i, i + 1);
        if (i + geo.size < geo.n) add(i, i + geo.size);
    }
    return signs;
}

// 埋まった盤に合う矢印：丸のマスから、となり（ななめも）へ2〜3マス。矢印どうしは重ならない
function arrowsOf(geo, full, random) {
    const { size, n } = geo;
    const used = new Set();
    const arrows = [];
    const around = (i) => [-1, 0, 1].flatMap(dr => [-1, 0, 1].map(dc => [Math.floor(i / size) + dr, (i % size) + dc]))
        .filter(([r, c]) => r >= 0 && c >= 0 && r < size && c < size).map(([r, c]) => r * size + c).filter(j => j !== i);
    const want = size === 9 ? 10 : 5;
    for (const head of shuffle(Array.from({ length: n }, (_, i) => i), random)) {
        if (arrows.length >= want) break;
        if (used.has(head) || full[head] < 3) continue;
        let tries = 0;
        const grow = (path, rest) => {
            if (++tries > 60) return null;
            if (!rest) return path.length >= 2 ? path : null;
            if (path.length >= 3) return null;
            const from = path.at(-1) ?? head;
            for (const next of shuffle(around(from), random)) {
                if (next === head || used.has(next) || path.includes(next) || full[next] > rest) continue;
                const found = grow([...path, next], rest - full[next]);
                if (found) return found;
            }
            return null;
        };
        const path = grow([], full[head]);
        if (!path) continue;
        [head, ...path].forEach(cell => used.add(cell));
        arrows.push([head, ...path]);
    }
    return arrows;
}

// 埋まった盤に合う温度計：根元から、となり（ななめも）の大きい数字へ進む。長くなるよう、次はいちばん小さい数字を選ぶ
// 温度計どうしは重ならず、ななめの線が交差しないようにする
function thermosOf(geo, full, random) {
    const { size, n } = geo;
    const [want, longest] = size === 9 ? [9, 6] : [5, 4];
    const used = new Set();
    const crossings = new Set(); // ななめに使った 2×2 の左上
    const at = (i) => [Math.floor(i / size), i % size];
    const blockOf = (a, b) => {
        const [ar, ac] = at(a);
        const [br, bc] = at(b);
        return ar !== br && ac !== bc ? Math.min(ar, br) * size + Math.min(ac, bc) : null;
    };
    const around = (i) => {
        const [r, c] = at(i);
        return [-1, 0, 1].flatMap(dr => [-1, 0, 1].map(dc => [r + dr, c + dc]))
            .filter(([y, x]) => y >= 0 && x >= 0 && y < size && x < size).map(([y, x]) => y * size + x).filter(j => j !== i);
    };
    const thermos = [];
    for (const head of shuffle(Array.from({ length: n }, (_, i) => i), random)) {
        if (thermos.length >= want) break;
        if (used.has(head) || full[head] > 3) continue;
        const path = [head];
        const diagonals = [];
        while (path.length < longest) {
            const from = path.at(-1);
            let best = -1;
            for (const next of shuffle(around(from), random)) {
                if (used.has(next) || full[next] <= full[from] || crossings.has(blockOf(from, next))) continue;
                if (best < 0 || full[next] < full[best]) best = next;
            }
            if (best < 0) break;
            const block = blockOf(from, best);
            if (block !== null) diagonals.push(block);
            path.push(best);
        }
        if (path.length < 3) continue;
        path.forEach(cell => used.add(cell));
        diagonals.forEach(block => crossings.add(block));
        thermos.push(path);
    }
    return thermos;
}

// 大小・矢印で最初から出す数字の下限（少なくしすぎると長くなり、多いと印が要らなくなる）
const EXTRA_MIN_GIVENS = { greater: { easy: 0, normal: 18, hard: 0 }, arrow: { easy: 0, normal: 24, hard: 0 }, thermo: { easy: 0, normal: 16, hard: 0 }, sandwich: { easy: 0, normal: 24, hard: 0 }, nonconsecutive: { easy: 0, normal: 18, hard: 0 },
    xv: { easy: 10, normal: 24, hard: 0 }, kropki: { easy: 8, normal: 20, hard: 0 }, parity: { easy: 0, normal: 26, hard: 0 } };

// 埋まった盤の、外の合計
function sandwichOf(size, full) {
    const sum = (line) => {
        const [a, b] = [line.indexOf(1), line.indexOf(size)].sort((x, y) => x - y);
        return line.slice(a + 1, b).reduce((total, d) => total + d, 0);
    };
    const at = Array.from({ length: size }, (_, i) => i);
    return { rows: at.map(r => sum(at.map(c => full[r * size + c]))), cols: at.map(c => sum(at.map(r => full[r * size + c]))) };
}

// 埋まった盤に合う XV の印・クロプキの丸（合う所は全部に付ける。1 と 2 の丸は、どちらかをでたらめに）
function marksOf(rule, size, full, random) {
    const marks = [];
    for (const [a, b] of sidePairs(size)) {
        const found = rule(full[a], full[b]);
        if (found.length) marks.push([a, b, found[found.length > 1 ? randomInt(random, found.length) : 0]]);
    }
    return marks;
}

// 偶奇の印：盤の4割ほどのマスに、点対称の組で付ける
function parityOf(full, random) {
    const n = full.length;
    const parity = new Array(n).fill(0);
    const order = shuffle(Array.from({ length: Math.floor(n / 2) }, (_, i) => i), random);
    for (const cell of order.slice(0, Math.round(n * 0.2))) {
        for (const i of [cell, n - 1 - cell]) parity[i] = full[i] % 2 ? 1 : 2;
    }
    return parity;
}

// 非連続の埋まった盤。候補の少ないマスから埋め、行き詰まりは早めに戻る。節の数が limit を超えたらあきらめる（null）
function nonconsecutiveGrid(base, random, limit = 1500) {
    const geo = geometry(base);
    const sides = Array.from({ length: geo.n }, () => []);
    for (const [a, b] of sidePairs(geo.size)) {
        sides[a].push(b);
        sides[b].push(a);
    }
    let nodes = 0;
    const fill = (grid, cand) => {
        if (++nodes > limit) return null;
        let best = -1;
        for (let i = 0; i < geo.n; i++) {
            if (grid[i]) continue;
            if (!cand[i]) return null;
            if (best < 0 || bitCount(cand[i]) < bitCount(cand[best])) best = i;
        }
        if (best < 0) return grid;
        for (const d of shuffle(digitsOf(cand[best]), random)) {
            const nextGrid = grid.slice();
            const nextCand = cand.slice();
            place(geo, nextGrid, nextCand, best, d);
            for (const p of sides[best]) nextCand[p] &= ~(7 << (d - 1));
            const found = fill(nextGrid, nextCand);
            if (found) return found;
            if (nodes > limit) return null;
        }
        return null;
    };
    return fill(new Array(geo.n).fill(0), new Array(geo.n).fill(geo.full));
}

function generateExtra(variant, difficulty, spec, random) {
    const base = { size: spec.size, boxWidth: spec.boxWidth, boxHeight: spec.boxHeight };
    const geo = geometry(base);
    let full = null;
    if (variant === 'nonconsecutive') while (!full) full = nonconsecutiveGrid(base, random);
    else full = fullGrid(base, random);
    const extra = variant === 'nonconsecutive' ? {}
        : variant === 'xv' ? { xv: marksOf(marksBetween.xv, spec.size, full, random) }
        : variant === 'kropki' ? { dots: marksOf(marksBetween.kropki, spec.size, full, random) }
        : variant === 'parity' ? { parity: parityOf(full, random) }
        : variant === 'sandwich' ? { sandwich: sandwichOf(spec.size, full) }
            : variant === 'greater' ? { signs: signsOf(geo, full) }
        : variant === 'thermo' ? { thermos: thermosOf(geo, full, random) }
            : { arrows: arrowsOf(geo, full, random) };
    return dig({ ...base, variant, ...extra }, { ...spec, minGivens: EXTRA_MIN_GIVENS[variant][difficulty] }, full.slice(), random);
}

// 埋まった盤から、点対称の組で数字を抜いていく。抜いても理屈で解ける間だけ抜く（解は1つのまま）
function dig(base, spec, givens, random) {
    const n = givens.length;
    let count = n;
    const order = shuffle(Array.from({ length: Math.ceil(n / 2) }, (_, i) => i), random);
    for (const cell of order) {
        const mirror = n - 1 - cell;
        const removing = cell === mirror ? 1 : 2;
        if (count - removing < spec.minGivens) continue;
        const saved = [givens[cell], givens[mirror]];
        givens[cell] = 0;
        givens[mirror] = 0;
        if (solvableByLogic({ ...base, givens }, spec.level, givens)) count -= removing;
        else [givens[cell], givens[mirror]] = saved;
    }
    return { ...base, givens };
}

// ---------- 対角線・ジグソー ----------

// 組の形：四角いブロックから始めて、となり合う2つの組がマスを1つずつ交換する（どちらの組もつながったままのときだけ）
function jigsawRegions({ size, boxWidth, boxHeight }, random) {
    const n = size * size;
    const regions = Array.from({ length: n }, (_, i) => Math.floor(Math.floor(i / size) / boxHeight) * (size / boxWidth) + Math.floor((i % size) / boxWidth));
    const around = (i) => [i - size, i + size, i % size ? i - 1 : -1, i % size < size - 1 ? i + 1 : -1].filter(j => j >= 0 && j < n);
    const connected = (region) => {
        const seen = new Set([regions.indexOf(region)]);
        for (const cell of seen) for (const next of around(cell)) if (regions[next] === region) seen.add(next);
        return seen.size === size;
    };
    for (let step = 0, swaps = 0; step < 3000 && swaps < size * 8; step++) {
        const a = randomInt(random, n);
        const from = regions[a];
        const others = around(a).filter(j => regions[j] !== from);
        if (!others.length) continue;
        const to = regions[others[randomInt(random, others.length)]];
        const back = [];
        for (let j = 0; j < n; j++) if (regions[j] === to && around(j).some(k => k !== a && regions[k] === from)) back.push(j);
        if (!back.length) continue;
        const b = back[randomInt(random, back.length)];
        regions[a] = to;
        regions[b] = from;
        if (connected(from) && connected(to)) swaps++;
        else {
            regions[a] = from;
            regions[b] = to;
        }
    }
    return regions;
}

// 対角線・ジグソーの埋まった盤。候補の少ないマスから埋め、節の数が limit を超えたらあきらめる（null）
function limitedGrid(puzzle, random, limit = 3000) {
    const geo = geometry(puzzle);
    const grid = new Array(geo.n).fill(0);
    let nodes = 0;
    const fill = () => {
        if (++nodes > limit) return false;
        let best = -1;
        let bestMask = 0;
        let bestCount = geo.size + 1;
        for (let i = 0; i < geo.n && bestCount > 1; i++) {
            if (grid[i]) continue;
            let used = 0;
            for (const p of geo.peers[i]) if (grid[p]) used |= bitOf(grid[p]);
            const mask = geo.full & ~used;
            const count = bitCount(mask);
            if (count < bestCount) [best, bestMask, bestCount] = [i, mask, count];
        }
        if (best < 0) return true;
        for (const d of shuffle(digitsOf(bestMask), random)) {
            grid[best] = d;
            if (fill()) return true;
            grid[best] = 0;
        }
        return false;
    };
    return fill() ? grid : null;
}

const VARIANT_GRIDS = 500; // 盤を作り直す回数の上限（ふつうは数回で作れる）
const VARIANT_DIGS = 8;    // むずかしい問題になるまで抜き直す回数の上限

function generateVariant(variant, spec, random) {
    const shape = { size: spec.size, boxWidth: spec.boxWidth, boxHeight: spec.boxHeight };
    let puzzle = null;
    let digs = 0;
    for (let attempt = 0; attempt < VARIANT_GRIDS && digs < VARIANT_DIGS; attempt++) {
        const base = { ...shape, variant, ...(variant === 'jigsaw' ? { regions: jigsawRegions(shape, random) } : {}) };
        const full = limitedGrid(base, random);
        if (!full) continue;
        digs++;
        puzzle = dig(base, spec, full, random);
        if (!spec.needsLevel2 || !solvableByLogic(puzzle, 1)) break;
    }
    return puzzle;
}

// ---------- つながった盤 ----------

// 最初に出す数字の割合の下限（むずかしいは、抜けるだけ抜く）
const LINKED_SPECS = { easy: { level: 1, givens: 0.46 }, normal: { level: 1, givens: 0.38 }, hard: { level: 2, givens: 0 } };

function generateLinked(variant, difficulty, random) {
    const base = { size: 9, boxWidth: 3, boxHeight: 3, variant, boards: LINKED[variant].boards.map(b => b.slice()) };
    const spec = LINKED_SPECS[difficulty] ?? LINKED_SPECS.normal;
    let puzzle = null;
    for (let digs = 0, attempt = 0; digs < 6 && attempt < 200; attempt++) {
        const full = limitedGrid(base, random, 2000);
        if (!full) continue;
        digs++;
        puzzle = dig(base, { level: spec.level, minGivens: Math.round(full.length * spec.givens) }, full, random);
        // むずかしいは、できるだけ、一つに決まるマスを探すだけでは解けない問題にする
        if (spec.level < 2 || !solvableByLogic(puzzle, 1)) break;
    }
    return puzzle;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const variant = variantOfSeed(seed);
    if (LINKED[variant]) return generateLinked(variant, difficulty, random);
    if (['xv', 'kropki', 'parity'].includes(variant)) {
        // むずかしいは、一つに決まるマスを探すだけでは解けない問題になるまで作り直す
        let puzzle = null;
        for (let attempt = 0; attempt < VARIANT_DIGS; attempt++) {
            puzzle = generateExtra(variant, SPECS[difficulty] ? difficulty : 'normal', spec, random);
            if (!spec.needsLevel2 || !solvableByLogic(puzzle, 1)) break;
        }
        return puzzle;
    }
    if (['greater', 'arrow', 'thermo', 'sandwich', 'nonconsecutive'].includes(variant)) return generateExtra(variant, SPECS[difficulty] ? difficulty : 'normal', spec, random);
    if (variant === 'hyper') return generateVariant(variant, HYPER_SPECS[difficulty] ?? HYPER_SPECS.normal, random);
    if (variant !== 'standard') return generateVariant(variant, spec, random);
    const base = { size: spec.size, boxWidth: spec.boxWidth, boxHeight: spec.boxHeight };
    let puzzle = null;
    for (let attempt = 0; attempt < 60; attempt++) {
        puzzle = dig(base, spec, fullGrid(base, random), random);
        // むずかしいは、一つに決まるマスを探すだけでは解けない問題にする
        if (!spec.needsLevel2 || !solvableByLogic(puzzle, 1)) break;
    }
    return puzzle;
}
