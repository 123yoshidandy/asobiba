/**
 * へやわけ（Heyawake）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, rooms }   盤は size×size。rooms は盤を長方形に分けた部屋の配列 { r, c, h, w, n }
 *                                 （左上のマスが r 行 c 列、高さ h・幅 w。n は黒マスの数。数字のない部屋は null）。答えは入れない
 * 状態 state  = { marks }         marks は 0（空き）・1（黒）・2（印＝白で確定）のマスごとの配列
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) 数字のある部屋は、黒マスがその数だけある（数字のない部屋は何個でもよい）
 *   (2) 黒いマスは、縦横に隣りあわない
 *   (3) 黒くないマスは、全部が縦横につながっている
 *   (4) 黒くないマスが縦か横に切れ目なく続く列は、3つ以上の部屋にまたがらない
 * 印（2）は、白で確定させるための目印で、判定には使わない（黒でないマスは、印がなくても白）
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    easy: { size: 6, maxArea: 8, keep: 0.7 },
    normal: { size: 8, maxArea: 10, keep: 0.5 },
    hard: { size: 10, maxArea: 12, keep: 0.35 }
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

// 問題ごとの索引：マスの部屋・部屋のマス・「3つの部屋にまたがる最小の列」（窓）
const indexCache = new WeakMap();
function indexOf(puzzle) {
    let ix = indexCache.get(puzzle);
    if (!ix) {
        const geo = geometry(puzzle.size);
        const roomOf = new Int16Array(geo.n).fill(-1);
        const rooms = puzzle.rooms.map((room, k) => {
            const cells = [];
            for (let r = room.r; r < room.r + room.h; r++) {
                for (let c = room.c; c < room.c + room.w; c++) { roomOf[r * puzzle.size + c] = k; cells.push(r * puzzle.size + c); }
            }
            return { cells, n: room.n ?? null, index: k };
        });
        // 窓：ある部屋をまるごと含み、その前後の部屋のマスを1つずつ含む、まっすぐな列。窓の中に黒が1つはなければ、白の列が3部屋を貫く
        const windows = [];
        for (const line of geo.lines) {
            const segs = [];
            for (let i = 0; i < line.cells.length; i++) {
                const room = roomOf[line.cells[i]];
                if (segs.length && segs[segs.length - 1].room === room) segs[segs.length - 1].end = i;
                else segs.push({ room, start: i, end: i });
            }
            for (let s = 1; s + 1 < segs.length; s++) {
                windows.push({ cells: line.cells.slice(segs[s - 1].end, segs[s + 1].start + 1), line, rooms: [segs[s - 1].room, segs[s].room, segs[s + 1].room] });
            }
        }
        ix = { puzzle, geo, size: puzzle.size, n: geo.n, nb: geo.neighbors, roomOf, rooms, windows };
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
// kind: 'adjacent'（黒が隣りあう）・'room'（部屋の黒の数が合わない）・'line'（白の列が3部屋を貫く）・'split'（白がつながらない）
function propagate(ix, st) {
    const { n, nb, rooms, windows } = ix;
    for (;;) {
        let changed = false;
        for (let i = 0; i < n; i++) {
            if (st[i] !== BLK) continue;
            for (const j of nb[i]) {
                if (st[j] === BLK) return { kind: 'adjacent', cells: [i, j] };
                if (st[j] === UNK) { st[j] = WHT; changed = true; }
            }
        }
        for (const room of rooms) {
            if (room.n === null) continue;
            let b = 0;
            let u = 0;
            for (const c of room.cells) { if (st[c] === BLK) b++; else if (st[c] === UNK) u++; }
            if (b > room.n || b + u < room.n) return { kind: 'room', cells: room.cells };
            if (u > 0 && (b === room.n || b + u === room.n)) {
                const value = b === room.n ? WHT : BLK;
                for (const c of room.cells) if (st[c] === UNK) st[c] = value;
                changed = true;
            }
        }
        for (const win of windows) {
            let unk = -1;
            let count = 0;
            let satisfied = false;
            for (const c of win.cells) {
                if (st[c] === BLK) { satisfied = true; break; }
                if (st[c] === UNK) { count++; unk = c; }
            }
            if (satisfied) continue;
            if (count === 0) return { kind: 'line', cells: win.cells };
            if (count === 1) { st[unk] = BLK; changed = true; }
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

// 分かれ道に使うマス：数字のある部屋でまだ決まっていないものの中で、空きがいちばん少ない部屋 → まだ黒がない窓 → 空きのマス
function branchCell(ix, st) {
    let bestCell = -1;
    let bestScore = 1e9;
    for (const room of ix.rooms) {
        if (room.n === null) continue;
        let u = 0;
        let first = -1;
        for (const c of room.cells) if (st[c] === UNK) { u++; if (first < 0) first = c; }
        if (u > 0 && u < bestScore) { bestScore = u; bestCell = first; }
    }
    if (bestCell >= 0) return bestCell;
    for (const win of ix.windows) {
        let u = 0;
        let first = -1;
        let satisfied = false;
        for (const c of win.cells) {
            if (st[c] === BLK) { satisfied = true; break; }
            if (st[c] === UNK) { u++; if (first < 0) first = c; }
        }
        if (!satisfied && u > 0 && u < bestScore) { bestScore = u; bestCell = first; }
    }
    if (bestCell >= 0) return bestCell;
    return st.indexOf(UNK);
}

// 解の数え上げ：limit 個まで数える。解は「黒いマスの集合」。1つ目の解の黒マスの配列（0/1）も返す
// maxNodes は、探索の枝の数の上限（問題を作るときに、重すぎる問題を捨てるため）。超えたら exceeded: true で打ち切る
export function countSolutions(puzzle, limit = 2, maxNodes = Infinity) {
    const ix = indexOf(puzzle);
    let count = 0;
    let first = null;
    let nodes = 0;
    const search = (st0) => {
        if (++nodes > maxNodes) return;
        const st = st0.slice();
        if (propagate(ix, st)) return;
        const target = branchCell(ix, st);
        if (target < 0) {
            if (!first) first = Array.from(st, v => (v === BLK ? 1 : 0));
            count++;
            return;
        }
        for (const value of [BLK, WHT]) {
            if (count >= limit) return;
            const next = st.slice();
            next[target] = value;
            search(next);
        }
    };
    search(new Uint8Array(ix.n));
    return { count, black: first, exceeded: nodes > maxNodes };
}

// ───────── 判定 ─────────

// 黒でないマスが縦横に切れ目なく続く列（行・列ごとの最大の列）のうち、3つ以上の部屋にまたがるもの：{ cells, rooms }
function whiteRuns(ix, black) {
    const out = [];
    for (const line of ix.geo.lines) {
        let run = [];
        const flush = () => {
            if (run.length) {
                const rooms = new Set(run.map(c => ix.roomOf[c]));
                if (rooms.size >= 3) out.push({ cells: run, rooms: [...rooms] });
            }
            run = [];
        };
        for (const c of line.cells) {
            if (black[c]) flush();
            else run.push(c);
        }
        flush();
    }
    return out;
}

// 黒（1）のマスの配列から、決まりをどれだけ破っているか
//   rooms    数字と黒の数が合わない部屋 { room, count, n }
//   adjacent 隣りあう黒 [a, b]
//   runs     3つ以上の部屋にまたがる白の列 { cells, rooms }
//   islands  つながっていない白のマス
export function violations(puzzle, black) {
    const ix = indexOf(puzzle);
    const rooms = [];
    for (const room of ix.rooms) {
        if (room.n === null) continue;
        const count = room.cells.filter(c => black[c]).length;
        if (count !== room.n) rooms.push({ room: room.index, count, n: room.n });
    }
    const adjacent = [];
    for (let i = 0; i < ix.n; i++) {
        if (!black[i]) continue;
        for (const j of ix.nb[i]) if (j > i && black[j]) adjacent.push([i, j]);
    }
    const runs = whiteRuns(ix, black);
    const st = Uint8Array.from(black, b => (b ? BLK : UNK));
    const { comp, count } = components(ix, st);
    // いちばん大きい成分以外を、つながっていない白とする
    const sizes = new Array(count).fill(0);
    comp.forEach(c => { if (c >= 0) sizes[c]++; });
    const main = sizes.indexOf(Math.max(...sizes, 0));
    const islands = [];
    comp.forEach((c, i) => { if (c >= 0 && c !== main) islands.push(i); });
    return { rooms, adjacent, runs, islands };
}

export const blackOf = (state) => state.marks.map(m => (m === BLACK ? 1 : 0));

// 状態の判定。solved は黒だけで決まる（印は見ない）。errors は、いまの時点でまちがいと言えるマス
//   黒が隣りあうマス・黒が多すぎる部屋の黒マス・残りがぜんぶ黒でも足りない部屋の印のマス
//   印（白で確定）のマスだけで3部屋を貫く列の印のマス
//   ほかの決まりがすべて守れているのに白がつながっていないとき：つながっていない白のマス
export function judge(puzzle, state) {
    const ix = indexOf(puzzle);
    const black = blackOf(state);
    const v = violations(puzzle, black);
    const bad = new Set();
    for (const [a, b] of v.adjacent) { bad.add(a); bad.add(b); }
    for (const room of ix.rooms) {
        if (room.n === null) continue;
        let b = 0;
        let open = 0;
        for (const c of room.cells) { if (state.marks[c] === BLACK) b++; else if (state.marks[c] === EMPTY) open++; }
        if (b > room.n) for (const c of room.cells) { if (state.marks[c] === BLACK) bad.add(c); }
        if (b + open < room.n) for (const c of room.cells) { if (state.marks[c] === MARK) bad.add(c); }
    }
    for (const win of ix.windows) {
        if (win.cells.every(c => state.marks[c] === MARK)) for (const c of win.cells) bad.add(c);
    }
    // 白が分かれるのは、黒を足しても直らないので、途中でもいつでも赤くする
    for (const i of v.islands) bad.add(i);
    return {
        solved: !v.rooms.length && !v.adjacent.length && !v.runs.length && !v.islands.length,
        errors: [...bad].sort((a, b) => a - b),
        violations: v
    };
}

// ───────── ヒント：理屈で決まるマス ─────────

export const lineName = (line) => (line.kind === 'row' ? `上から${line.index + 1}行目` : `左から${line.index + 1}列目`);

// いまの印から、1手で決まるマスを全部出す（連鎖はしない）。st は 0/1/2（印と黒だけを入れたもの）
// { cell, value（BLK か WHT）, rule, from, room?, window? }
//   adjacent 黒のとなりは白 / full 数字の数だけ黒がそろった部屋の残りは白 / need 黒にできるマスが数字ちょうどの部屋は全部黒
//   line 白だと3部屋を貫く列の、最後の空き / cut そこを黒にすると白が離れる
export function directDeductions(puzzle, st) {
    const ix = indexOf(puzzle);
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
        if (st[i] === BLK) for (const j of ix.nb[i]) add({ cell: j, value: WHT, rule: 'adjacent', from: [i] });
    }
    for (const room of ix.rooms) {
        if (room.n === null) continue;
        const blacks = room.cells.filter(c => st[c] === BLK);
        const unknown = room.cells.filter(c => st[c] === UNK);
        if (!unknown.length) continue;
        if (blacks.length === room.n) for (const c of unknown) add({ cell: c, value: WHT, rule: 'full', from: blacks, room: room.index });
        else if (blacks.length + unknown.length === room.n) for (const c of unknown) add({ cell: c, value: BLK, rule: 'need', from: blacks, room: room.index });
    }
    for (const win of ix.windows) {
        if (win.cells.some(c => st[c] === BLK)) continue;
        const open = win.cells.filter(c => st[c] === UNK);
        if (open.length === 1) add({ cell: open[0], value: BLK, rule: 'line', from: win.cells.filter(c => c !== open[0]), window: win });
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

export const roomCells = (puzzle, index) => indexOf(puzzle).rooms[index].cells;
export const roomIndexOf = (puzzle) => indexOf(puzzle).roomOf;
export const roomsOf = (puzzle) => indexOf(puzzle).rooms;

// ───────── 問題を作る ─────────

// 盤を長方形の部屋に分ける：大きい長方形を、長い辺のほうでランダムに割っていく（辺が4以上なら、細い部屋ができないように、両側を2以上にする）
function randomRooms(size, maxArea, random) {
    const out = [];
    const cut = (len) => (len >= 4 ? 2 + randomInt(random, len - 3) : 1 + randomInt(random, len - 1));
    const split = (r, c, h, w) => {
        const area = h * w;
        if (area === 1 || (area <= maxArea && random() < (area <= 2 ? 0.9 : 0.45))) { out.push({ r, c, h, w, n: null }); return; }
        const horizontal = h === w ? random() < 0.5 : h > w;   // 行のあいだで割る（上下に分ける）か
        if (horizontal && h >= 2) {
            const k = cut(h);
            split(r, c, k, w); split(r + k, c, h - k, w);
        } else if (w >= 2) {
            const k = cut(w);
            split(r, c, h, k); split(r, c + k, h, w - k);
        } else {
            const k = cut(h);
            split(r, c, k, w); split(r + k, c, h - k, w);
        }
    };
    split(0, 0, size, size);
    return out;
}

// 答え（黒のマス）を作る：3部屋を貫く白の列がなくなるまで、まだ黒のない窓のマスを黒にしていく（行きづまったら戻る）。そのあと、少し黒を足す。作れなければ null
function randomBlacks(puzzle, random, extra) {
    const ix = indexOf(puzzle);
    let budget = 3000;
    const legalExtra = (st, cell) => st[cell] !== BLK && !ix.nb[cell].some(j => st[j] === BLK) && (st[cell] = BLK, isConnected(ix, st) || (st[cell] = UNK, false));
    const search = (st0) => {
        if (--budget < 0) return null;
        const st = st0.slice();
        if (propagate(ix, st)) return null;
        // まだ黒のない窓のうち、空きがいちばん少ないもの
        let best = null;
        let bestOpen = 1e9;
        for (const win of ix.windows) {
            if (win.cells.some(c => st[c] === BLK)) continue;
            const open = win.cells.filter(c => st[c] === UNK);
            if (open.length < bestOpen || (open.length === bestOpen && random() < 0.3)) { best = open; bestOpen = open.length; }
        }
        if (!best) {
            const done = st.map(v => (v === UNK ? WHT : v));
            return isConnected(ix, done) ? done : null;
        }
        for (const cell of shuffle(best.slice(), random)) {
            const next = st.slice();
            next[cell] = BLK;
            const found = search(next);
            if (found) return found;
            st[cell] = WHT;
            if (propagate(ix, st)) return null;
        }
        return null;
    };
    const st = search(new Uint8Array(ix.n));
    if (!st) return null;
    const order = shuffle(Array.from({ length: ix.n }, (_, i) => i), random);
    for (const cell of order) if (random() < extra) legalExtra(st, cell);
    return st;
}

// 解が1つか（探索が重すぎるものは、1つとは見なさない）
const NODE_LIMIT = 4000;
const isUnique = (puzzle) => {
    const { count, exceeded } = countSolutions(puzzle, 2, NODE_LIMIT);
    return count === 1 && !exceeded;
};

const countIn = (ix, black, cells) => cells.reduce((sum, c) => sum + (black[c] === BLK ? 1 : 0), 0);

// 解が1つになる問題を作る。部屋を分ける → 黒を置く → 全部の部屋に数字を書いて解を数える → 解が1つなら、解が1つのまま消せる数字を消す
export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const size = spec.size;
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    for (let round = 0; round < 400; round++) {
        const rooms = randomRooms(size, spec.maxArea, random);
        if (rooms.length < 4) continue;
        const bare = { size, rooms };
        const black = randomBlacks(bare, random, 0.15 + random() * 0.25);
        if (!black) continue;
        const ix = indexOf(bare);
        const full = { size, rooms: rooms.map((room, k) => ({ ...room, n: countIn(ix, black, ix.rooms[k].cells) })) };
        if (!isUnique(full)) continue;
        // 数字を、順に消してみる（消しても解が1つのままなら消す）
        // keep は、残す数字の割合の下限（数字が少なすぎる問題にしない）
        let puzzle = full;
        let left = full.rooms.length;
        const floor = Math.ceil(full.rooms.length * spec.keep);
        for (const k of shuffle(full.rooms.map((_, i) => i), random)) {
            if (left <= floor) break;
            const trial = { size, rooms: puzzle.rooms.map((room, i) => (i === k ? { ...room, n: null } : room)) };
            if (isUnique(trial)) { puzzle = trial; left--; }
        }
        return puzzle;
    }
    throw new Error('問題を作れませんでした');
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const { errors, violations: v } = judge(puzzle, state);
    if (!errors.length) return null;
    if (v.adjacent.length) return '黒が隣りあっています';
    if (v.islands.length) return '白が分かれています';
    const ix = indexOf(puzzle);
    const rooms = ix.rooms.filter(room => room.n !== null).map(room => ({
        n: room.n,
        black: room.cells.filter(c => state.marks[c] === BLACK).length,
        open: room.cells.filter(c => state.marks[c] === EMPTY).length
    }));
    if (rooms.some(r => r.black > r.n)) return '部屋の黒が、数字より多いです';
    if (ix.windows.some(win => win.cells.every(c => state.marks[c] === MARK))) return '白が、3つの部屋を貫いています';
    if (rooms.some(r => r.black + r.open < r.n)) return '部屋の黒が、数字に届かなくなりました';
    return '白が分かれています';
}
