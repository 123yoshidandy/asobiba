/**
 * ひとりにしてくれ（Hitori）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, grid }   grid は size×size の数字（1〜size）。答えは入れない
 * 状態 state  = { marks }        marks は 0（空き）・1（黒）・2（印＝白で確定）のマスごとの配列
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) 黒くないマスは、同じ行・同じ列に同じ数字が2回以上ない
 *   (2) 黒いマスは、縦横に隣りあわない
 *   (3) 黒くないマスは、全部が縦横につながっている
 * 印（2）は、白で確定させるための目印で、判定には使わない（黒でないマスは、印がなくても白）
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    easy: { size: 5 },
    normal: { size: 7 },
    hard: { size: 9 }
};

export const EMPTY = 0;
export const BLACK = 1;
export const MARK = 2;

// 伝播の中では、0＝まだ・1＝黒・2＝白
const UNK = 0;
const BLK = 1;
const WHT = 2;

// 盤の形（大きさごとに1度だけ作る）
const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const n = size * size;
        const neighbors = Array.from({ length: n }, (_, i) => {
            const r = Math.floor(i / size);
            const c = i % size;
            const list = [];
            if (r > 0) list.push(i - size);
            if (c > 0) list.push(i - 1);
            if (c < size - 1) list.push(i + 1);
            if (r < size - 1) list.push(i + size);
            return list;
        });
        const lines = [];
        for (let k = 0; k < size; k++) {
            lines.push({ kind: 'row', index: k, cells: Array.from({ length: size }, (_, c) => k * size + c) });
            lines.push({ kind: 'col', index: k, cells: Array.from({ length: size }, (_, r) => r * size + k) });
        }
        geometryCache.set(size, { size, n, neighbors, lines });
    }
    return geometryCache.get(size);
}

// 問題ごとの索引：同じ行・列にある、同じ数字のマス
const indexCache = new WeakMap();
function indexOf(puzzle) {
    let ix = indexCache.get(puzzle);
    if (!ix) {
        const geo = geometry(puzzle.size);
        const dup = Array.from({ length: geo.n }, () => []);
        for (const line of geo.lines) {
            for (const a of line.cells) for (const b of line.cells) if (a !== b && puzzle.grid[a] === puzzle.grid[b]) dup[a].push(b);
        }
        ix = { puzzle, geo, size: puzzle.size, n: geo.n, grid: puzzle.grid, nb: geo.neighbors, dup };
        indexCache.set(puzzle, ix);
    }
    return ix;
}

// ───────── つながり（黒でないマスの連結成分と、切れ目になるマス） ─────────

// 黒でないマスの連結成分の番号（黒は -1）
function components(ix, st) {
    const comp = new Int16Array(ix.n).fill(-1);
    let count = 0;
    const stack = [];
    for (let s = 0; s < ix.n; s++) {
        if (st[s] === BLK || comp[s] >= 0) continue;
        comp[s] = count;
        stack.push(s);
        while (stack.length) {
            const v = stack.pop();
            for (const w of ix.nb[v]) if (st[w] !== BLK && comp[w] < 0) { comp[w] = count; stack.push(w); }
        }
        count++;
    }
    return { comp, count };
}

// 黒でないマスがひとつながりか（黒でないマスが無ければ true）
function isConnected(ix, st) {
    return components(ix, st).count <= 1;
}

// 切れ目（関節点）のうち、そこを黒くすると、白と決まったマスどうしが離れてしまうマス
function cutCells(ix, st) {
    const { n, nb } = ix;
    const disc = new Int16Array(n).fill(-1);
    const low = new Int16Array(n);
    const whites = new Int16Array(n);   // 部分木にある、白と決まったマスの数
    let totalWhite = 0;
    for (let i = 0; i < n; i++) if (st[i] === WHT) totalWhite++;
    const result = [];
    let time = 0;
    const visit = (v, parent) => {
        disc[v] = low[v] = time++;
        whites[v] = st[v] === WHT ? 1 : 0;
        let childrenWithWhite = 0;
        let essential = false;
        for (const w of nb[v]) {
            if (st[w] === BLK) continue;
            if (disc[w] < 0) {
                visit(w, v);
                whites[v] += whites[w];
                low[v] = Math.min(low[v], low[w]);
                if (low[w] >= disc[v]) {
                    if (whites[w] > 0) childrenWithWhite++;
                    // v を外すと w の側が切り離される。w の側にも、残りの側にも白があれば、v は外せない
                    if (parent >= 0 && whites[w] > 0 && totalWhite - whites[w] - (st[v] === WHT ? 1 : 0) > 0) essential = true;
                }
            } else if (w !== parent) low[v] = Math.min(low[v], disc[w]);
        }
        if (parent < 0 && childrenWithWhite >= 2) essential = true;
        if (essential && st[v] === UNK) result.push(v);
    };
    for (let s = 0; s < n; s++) {
        if (st[s] === BLK || disc[s] >= 0) continue;
        visit(s, -1);
    }
    return result;
}

// ───────── 伝播（解の数え上げと、ヒントの先読みで使う） ─────────

// st（0・1・2）を、決まりから決まるマスが無くなるまで進める。矛盾すれば { kind, cells } を返す（なければ null）
// kind: 'adjacent'（黒が隣りあう）・'dup'（白で同じ数字が重なる）・'split'（白がつながらない）
function propagate(ix, st) {
    const { n, nb, dup } = ix;
    for (;;) {
        let changed = false;
        for (let i = 0; i < n; i++) {
            if (st[i] === BLK) {
                for (const j of nb[i]) {
                    if (st[j] === BLK) return { kind: 'adjacent', cells: [i, j] };
                    if (st[j] === UNK) { st[j] = WHT; changed = true; }
                }
            } else if (st[i] === WHT) {
                for (const j of dup[i]) {
                    if (st[j] === WHT) return { kind: 'dup', cells: [i, j] };
                    if (st[j] === UNK) { st[j] = BLK; changed = true; }
                }
            }
        }
        if (changed) continue;
        // つながり：白と決まったマスは、同じ成分にいる。白のいない成分のマスは、黒にするしかない
        let whiteTotal = 0;
        for (let i = 0; i < n; i++) if (st[i] === WHT) whiteTotal++;
        if (!whiteTotal) return null;
        const { comp, count } = components(ix, st);
        if (count > 1) {
            let home = -1;
            for (let i = 0; i < n; i++) {
                if (st[i] !== WHT) continue;
                if (home < 0) home = comp[i];
                else if (comp[i] !== home) return { kind: 'split', cells: [i] };
            }
            for (let i = 0; i < n; i++) {
                if (st[i] === UNK && comp[i] !== home) { st[i] = BLK; changed = true; }
            }
            if (changed) continue;
        }
        for (const c of cutCells(ix, st)) { st[c] = WHT; changed = true; }
        if (!changed) return null;
    }
}

// 同じ数字のマスが、まだ両方とも黒でない（どちらかを黒にしなければならない）マス
function conflictCell(ix, st) {
    for (let i = 0; i < ix.n; i++) {
        if (st[i] === BLK) continue;
        for (const j of ix.dup[i]) if (st[j] !== BLK) return i;
    }
    return -1;
}

// 解の数え上げ：limit 個まで数える（0・1・2つ以上は正しく分かる。余分な黒を足す解は、1つずつ足したものだけ数える）。解は「黒いマスの集合」。1つ目の解の黒マスの配列（0/1）も返す
export function countSolutions(puzzle, limit = 2) {
    const ix = indexOf(puzzle);
    let count = 0;
    let first = null;
    const record = (st) => {
        if (!first) first = Array.from(st, v => (v === BLK ? 1 : 0));
        count++;
    };
    const search = (st0) => {
        const st = st0.slice();
        if (propagate(ix, st)) return;
        const cell = conflictCell(ix, st);
        if (cell < 0) {
            // 数字の重なりは残っていない。空きのマスは、白にするのが基本。黒にしても決まりを守れるマス（余分な黒）があれば、別の解になる
            const base = st.map(v => (v === UNK ? WHT : v));
            if (isConnected(ix, base)) {
                const mark = base.slice();
                record(mark);
                for (let i = 0; i < ix.n && count < limit; i++) {
                    if (st[i] !== UNK) continue;
                    const extra = base.slice();
                    extra[i] = BLK;
                    if (isConnected(ix, extra)) record(extra);
                }
                return;
            }
        }
        // 分かれ道：重なっているマス（なければ空きのマス）を、黒・白の順に試す
        const target = cell >= 0 ? cell : st.indexOf(UNK);
        if (target < 0) return;
        for (const value of [BLK, WHT]) {
            if (count >= limit) return;
            const next = st.slice();
            next[target] = value;
            search(next);
        }
    };
    search(new Uint8Array(ix.n));
    return { count, black: first };
}

// ───────── 判定 ─────────

// 黒（1）のマスの配列から、決まりをどれだけ破っているか
export function violations(puzzle, black) {
    const ix = indexOf(puzzle);
    const adjacent = [];
    const dup = [];
    for (let i = 0; i < ix.n; i++) {
        if (!black[i]) continue;
        for (const j of ix.nb[i]) if (j > i && black[j]) adjacent.push([i, j]);
    }
    for (let i = 0; i < ix.n; i++) {
        if (black[i]) continue;
        for (const j of ix.dup[i]) if (j > i && !black[j]) dup.push([i, j]);
    }
    const st = Uint8Array.from(black, b => (b ? BLK : UNK));
    const { comp, count } = components(ix, st);
    // いちばん大きい成分以外を、つながっていない白とする
    const sizes = new Array(count).fill(0);
    comp.forEach(c => { if (c >= 0) sizes[c]++; });
    const main = sizes.indexOf(Math.max(...sizes, 0));
    const islands = [];
    comp.forEach((c, i) => { if (c >= 0 && c !== main) islands.push(i); });
    return { adjacent, dup, islands };
}

export const blackOf = (state) => state.marks.map(m => (m === BLACK ? 1 : 0));

// 状態の判定。solved は黒だけで決まる（印は見ない）。errors は、いまの時点でまちがいと言えるマス
//   黒が隣りあうマス・印（白で確定）なのに同じ行・列に同じ数字があるマス
//   数字の重なりがすべて消えているのに、白がつながっていないとき：つながっていない白のマス
export function judge(puzzle, state) {
    const black = blackOf(state);
    const v = violations(puzzle, black);
    const bad = new Set();
    for (const [a, b] of v.adjacent) { bad.add(a); bad.add(b); }
    const ix = indexOf(puzzle);
    for (const [a, b] of v.dup) {
        if (state.marks[a] === MARK && state.marks[b] === MARK) { bad.add(a); bad.add(b); }
    }
    // 白が分かれるのは、黒を足しても直らないので、途中でもいつでも赤くする
    for (const i of v.islands) bad.add(i);
    void ix;
    return {
        solved: !v.adjacent.length && !v.dup.length && !v.islands.length,
        errors: [...bad].sort((a, b) => a - b),
        violations: v
    };
}

// ───────── ヒント：理屈で決まるマス ─────────

const DIRECTION = { up: '上', down: '下', left: '左', right: '右' };
export function directionName(size, from, to) {
    const d = to - from;
    if (d === -size) return DIRECTION.up;
    if (d === size) return DIRECTION.down;
    if (d === -1) return DIRECTION.left;
    return DIRECTION.right;
}

export const lineName = (line) => (line.kind === 'row' ? `上から${line.index + 1}行目` : `左から${line.index + 1}列目`);

// いまの印から、1手で決まるマスを全部出す（連鎖はしない）。st は 0/1/2（印と黒だけを入れたもの）
// { cell, value（BLK か WHT）, rule, from, line?, digit? }
export function directDeductions(puzzle, st) {
    const ix = indexOf(puzzle);
    const { geo, grid, size, nb, dup } = ix;
    const out = [];
    const seen = new Set();
    const add = (item) => {
        if (st[item.cell] !== UNK) return;
        const key = `${item.cell}:${item.value}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push(item);
    };
    for (let i = 0; i < ix.n; i++) {
        if (st[i] === BLK) for (const j of nb[i]) add({ cell: j, value: WHT, rule: 'adjacent', from: [i] });
        if (st[i] === WHT) for (const j of dup[i]) add({ cell: j, value: BLK, rule: 'dup', from: [i] });
    }
    // 数字の並び方から決まるもの：両はしが同じ数字なら、まん中は白。同じ数字が並んでいて、同じ行・列にもう1つあれば、そのマスは黒
    for (const line of geo.lines) {
        const cells = line.cells;
        for (let k = 0; k + 2 < size; k++) {
            if (grid[cells[k]] === grid[cells[k + 2]]) add({ cell: cells[k + 1], value: WHT, rule: 'sandwich', from: [cells[k], cells[k + 2]], line, digit: grid[cells[k]] });
        }
        for (let k = 0; k + 1 < size; k++) {
            if (grid[cells[k]] !== grid[cells[k + 1]]) continue;
            for (let m = 0; m < size; m++) {
                if (m === k || m === k + 1 || grid[cells[m]] !== grid[cells[k]]) continue;
                add({ cell: cells[m], value: BLK, rule: 'pair', from: [cells[k], cells[k + 1]], line, digit: grid[cells[k]] });
            }
        }
    }
    for (const cell of cutCells(ix, st)) add({ cell, value: WHT, rule: 'cut', from: [] });
    return out;
}

// 先読み：cell を value にしたと仮定して伝播し、矛盾するか
function contradicts(ix, st, cell, value) {
    const trial = st.slice();
    trial[cell] = value;
    return propagate(ix, trial);
}

// 先読みで決まるマス（黒を優先）。{ cell, value, kind, cells（行きづまる所） } か null。st は伝播済み
export function lookaheadDeduction(puzzle, st) {
    const ix = indexOf(puzzle);
    let white = null;
    for (let i = 0; i < ix.n; i++) {
        if (st[i] !== UNK) continue;
        const asWhite = contradicts(ix, st, i, WHT);
        if (asWhite) return { cell: i, value: BLK, kind: asWhite.kind, cells: asWhite.cells };
        if (!white) {
            const asBlack = contradicts(ix, st, i, BLK);
            if (asBlack) white = { cell: i, value: WHT, kind: asBlack.kind, cells: asBlack.cells };
        }
    }
    return white;
}

// 印から st（0/1/2）を作る
export const statusOf = (marks) => Uint8Array.from(marks, m => (m === BLACK ? BLK : m === MARK ? WHT : UNK));

// 答えの黒マス（0/1 の配列）。ヒントで何度も使うので、問題ごとに覚える
const solutionCache = new WeakMap();
export function solutionBlack(puzzle) {
    if (!solutionCache.has(puzzle)) solutionCache.set(puzzle, countSolutions(puzzle, 1).black);
    return solutionCache.get(puzzle);
}

// ───────── 問題を作る ─────────

// ラテン方陣（どの行・列にも 1〜N が1つずつ）：マスを順に、残っている数字からランダムに選んで深さ優先で埋める
export function randomLatinSquare(size, random) {
    const n = size * size;
    for (let attempt = 0; attempt < 50; attempt++) {
        const grid = new Array(n).fill(0);
        let budget = 20000;
        const fill = (cell) => {
            if (cell === n) return true;
            if (--budget < 0) return false;
            const r = Math.floor(cell / size);
            const c = cell % size;
            const used = new Set();
            for (let k = 0; k < c; k++) used.add(grid[r * size + k]);
            for (let k = 0; k < r; k++) used.add(grid[k * size + c]);
            const options = [];
            for (let d = 1; d <= size; d++) if (!used.has(d)) options.push(d);
            shuffle(options, random);
            for (const d of options) {
                grid[cell] = d;
                if (fill(cell + 1)) return true;
            }
            grid[cell] = 0;
            return false;
        };
        if (fill(0)) return grid;
    }
    // 見つからないときは、巡回する方陣（実際にはほぼ起きない）
    return Array.from({ length: n }, (_, i) => ((Math.floor(i / size) + (i % size)) % size) + 1);
}

// 黒マスを選ぶ：隣りあわず、白が全部つながる、これ以上は足せない（どの白も、黒の隣か、切れ目）配置
function pickBlacks(size, random) {
    const geo = geometry(size);
    const ix = { n: geo.n, nb: geo.neighbors };
    const st = new Uint8Array(geo.n);
    const order = shuffle(Array.from({ length: geo.n }, (_, i) => i), random);
    for (const cell of order) {
        if (st[cell] === BLK || geo.neighbors[cell].some(j => st[j] === BLK)) continue;
        st[cell] = BLK;
        if (!isConnected(ix, st)) st[cell] = UNK;
    }
    return st;
}

// 黒マスの数字を、同じ行・列の白と重なる数字にする（行と列の両方で重なる数字を優先する）
function assignValues(size, grid, blacks, random, only = null) {
    const geo = geometry(size);
    const out = grid.slice();
    const cells = only ?? Array.from({ length: geo.n }, (_, i) => i).filter(i => blacks[i] === BLK);
    for (const cell of cells) {
        const r = Math.floor(cell / size);
        const c = cell % size;
        const inRow = new Set();
        const inCol = new Set();
        for (let k = 0; k < size; k++) {
            if (blacks[r * size + k] !== BLK) inRow.add(out[r * size + k]);
            if (blacks[k * size + c] !== BLK) inCol.add(out[k * size + c]);
        }
        const both = [...inRow].filter(d => inCol.has(d));
        const any = [...new Set([...inRow, ...inCol])];
        const pool = both.length && random() < 0.5 ? both : any;
        out[cell] = pool[randomInt(random, pool.length)];
    }
    return out;
}

// 解が1つになるまで、黒マスの数字を替えていく。うまくいかなければ、黒マスの置き方からやり直す
export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const size = spec.size;
    // 積は 2^53 を超えて下位のビットが落ちるため、問題の種類は約700万通りになる（重なりは1%強）。
    // ただし、シードは保存した途中経過や対戦の部屋から generate で問題を作り直す元なので、式を変えると
    // 続きの盤面や版の違う端末と食い違う。そのため、あえて直さずに残している
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    const geo = geometry(size);
    for (let round = 0; round < 400; round++) {
        const latin = randomLatinSquare(size, random);
        const blacks = pickBlacks(size, random);
        const blackCells = Array.from({ length: geo.n }, (_, i) => i).filter(i => blacks[i] === BLK);
        let grid = assignValues(size, latin, blacks, random);
        let puzzle = { size, grid };
        let result = countSolutions(puzzle, 4);
        for (let step = 0; step < 60 && result.count !== 1; step++) {
            if (result.count === 0) break;
            // 別の解で黒になっているマスと、いまの黒マスのちがい：そのあたりの黒マスの数字を替える
            const pick = shuffle(blackCells.slice(), random).slice(0, 1 + randomInt(random, 2));
            const trialGrid = assignValues(size, grid, blacks, random, pick);
            const trial = { size, grid: trialGrid };
            const trialResult = countSolutions(trial, 4);
            if (trialResult.count >= 1 && trialResult.count <= result.count) {
                grid = trialGrid;
                puzzle = trial;
                result = trialResult;
            }
        }
        if (result.count === 1) return puzzle;
    }
    throw new Error('問題を作れませんでした');
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const { errors, violations: v } = judge(puzzle, state);
    if (!errors.length) return null;
    if (v.adjacent.length) return '黒が隣りあっています';
    if (v.islands.length) return '白が分かれています';
    if (v.dup.some(([a, b]) => state.marks[a] === MARK && state.marks[b] === MARK)) return '印のマスで、同じ数字が重なっています';
    return '白が分かれています';
}
