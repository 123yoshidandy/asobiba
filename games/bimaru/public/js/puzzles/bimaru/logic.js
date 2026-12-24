/**
 * ビマル（Bimaru・戦艦パズル）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, rows, cols, fleet, givens }
 *   rows・cols  各行・各列にある船のマスの数
 *   fleet       船の長さの一覧（大きい順。例 [4, 3, 3, 2, 2, 2, 1, 1, 1, 1]）。海にある船は、これで全部
 *   givens      size×size。最初から開いているヒント。0 なし・1 水・2 単独の船（丸）・3 上の端・4 下の端・5 左の端・6 右の端・7 中（四角）
 *               3〜6 は、船のマスで、船がどちらへ伸びているかも分かる（3 は、そのマスが船の上の端で、下へ続く）
 * 状態 state  = { marks }   marks は 0（空き）・1（水）・2（船）のマスごとの配列。ヒントのマスは 0 のまま（動かせない）
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) 各行・各列の船のマスの数が、書かれた数と同じ
 *   (2) 船は縦か横にまっすぐで、船どうしは斜めを含めて接しない
 *   (3) 船の長さと数は、fleet のとおり（ちょうど）
 *   (4) ヒントのマスは、ヒントのとおり（水のマスに船はない。船のヒントは、その形のとおりに船がつながっている）
 * 水（1）は、判定には使わない（船でないマスは、水の印がなくても水）
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    // minGivens：ヒントの数の下限（理屈で解けるままこの数まで減らす）
    easy: { size: 6, fleet: [3, 2, 2, 1, 1, 1], minGivens: 4 },
    normal: { size: 8, fleet: [4, 3, 2, 2, 1, 1, 1], minGivens: 5 },
    hard: { size: 10, fleet: [4, 3, 3, 2, 2, 2, 1, 1, 1, 1], minGivens: 6 }
};

export const EMPTY = 0;
export const WATER = 1;
export const SHIP = 2;

// ヒントの種類
export const G_WATER = 1;
export const G_SINGLE = 2;
export const G_TOP = 3;
export const G_BOTTOM = 4;
export const G_LEFT = 5;
export const G_RIGHT = 6;
export const G_MID = 7;

// 方向：0 上・1 下・2 左・3 右
const DR = [-1, 1, 0, 0];
const DC = [0, 0, -1, 1];
export const DIR_NAMES = ['上', '下', '左', '右'];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

// 船のヒントごとの、船がなければならない（need）・あってはならない（forbid）となりの方向
const PIECE_RULES = {
    [G_SINGLE]: { need: [], forbid: [0, 1, 2, 3] },
    [G_TOP]: { need: [1], forbid: [0, 2, 3] },
    [G_BOTTOM]: { need: [0], forbid: [1, 2, 3] },
    [G_LEFT]: { need: [3], forbid: [0, 1, 2] },
    [G_RIGHT]: { need: [2], forbid: [0, 1, 3] }
};

export const SHIP_NAMES = { 4: '戦艦', 3: '巡洋艦', 2: '駆逐艦', 1: '潜水艦' };

export const fleetCounts = (fleet) => {
    const counts = [];
    for (const length of fleet) counts[length] = (counts[length] ?? 0) + 1;
    return Array.from(counts, c => c ?? 0);
};
export const maxLength = (fleet) => Math.max(...fleet);

// 船の並びから、そのマスの形（ヒントの種類 2〜7）。つながり方がおかしければ 0
export function pieceAt(isShip, n, r, c) {
    const at = (rr, cc) => rr >= 0 && cc >= 0 && rr < n && cc < n && isShip(rr * n + cc);
    const up = at(r - 1, c);
    const down = at(r + 1, c);
    const left = at(r, c - 1);
    const right = at(r, c + 1);
    const h = (left ? 1 : 0) + (right ? 1 : 0);
    const v = (up ? 1 : 0) + (down ? 1 : 0);
    if (h && v) return 0;
    if (!h && !v) return G_SINGLE;
    if (h === 2 || v === 2) return G_MID;
    if (down) return G_TOP;
    if (up) return G_BOTTOM;
    if (right) return G_LEFT;
    return G_RIGHT;
}

const validGivens = (puzzle) => Array.isArray(puzzle?.givens) && puzzle.givens.length === puzzle.size * puzzle.size
    && puzzle.givens.every(g => Number.isInteger(g) && g >= 0 && g <= 7);
export const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 3 && size <= 12 && validGivens(puzzle)
        && Array.isArray(puzzle.rows) && puzzle.rows.length === size && puzzle.rows.every(x => Number.isInteger(x) && x >= 0 && x <= size)
        && Array.isArray(puzzle.cols) && puzzle.cols.length === size && puzzle.cols.every(x => Number.isInteger(x) && x >= 0 && x <= size)
        && Array.isArray(puzzle.fleet) && puzzle.fleet.length > 0 && puzzle.fleet.every(x => Number.isInteger(x) && x >= 1 && x <= 5);
};

// ---------- 解の数え上げ（行ごとに、船の並び方を全部試す） ----------

const POP = new Uint8Array(1 << 12);
for (let m = 1; m < POP.length; m++) POP[m] = POP[m >> 1] + (m & 1);

function maxHorizontalRun(mask, n) {
    let best = 0;
    let run = 0;
    for (let c = 0; c < n; c++) {
        if ((mask >> c) & 1) { run++; if (run > best) best = run; } else run = 0;
    }
    return best;
}

// ヒントから、決まっている船のマス・水のマス（行ごとのビット）を出す。食い違えば null
function forcedCells(puzzle) {
    const n = puzzle.size;
    const ship = new Array(n).fill(0);
    const water = new Array(n).fill(0);
    let ok = true;
    const setShip = (r, c) => { if (r < 0 || c < 0 || r >= n || c >= n) ok = false; else ship[r] |= 1 << c; };
    const setWater = (r, c) => { if (r >= 0 && c >= 0 && r < n && c < n) water[r] |= 1 << c; };
    puzzle.givens.forEach((g, i) => {
        if (g === 0) return;
        const r = Math.floor(i / n);
        const c = i % n;
        if (g === G_WATER) { setWater(r, c); return; }
        setShip(r, c);
        for (const [dr, dc] of DIAG) setWater(r + dr, c + dc);
        const rule = PIECE_RULES[g];
        if (rule) {
            for (const d of rule.need) setShip(r + DR[d], c + DC[d]);
            for (const d of rule.forbid) setWater(r + DR[d], c + DC[d]);
        }
    });
    for (let r = 0; r < n; r++) if (ship[r] & water[r]) ok = false;
    return ok ? { ship, water } : null;
}

/**
 * 解を limit 個まで数える。{ count, ships（1つ目の解。マスごとの 0/1 の配列。なければ null）, other（2つ目の解）}
 */
export function countSolutions(puzzle, limit = 2) {
    const n = puzzle.size;
    const { rows, cols, fleet, givens } = puzzle;
    const counts = fleetCounts(fleet);
    const maxLen = maxLength(fleet);
    const forced = forcedCells(puzzle);
    if (!forced) return { count: 0, ships: null, other: null };
    const total = rows.reduce((a, b) => a + b, 0);
    if (total !== cols.reduce((a, b) => a + b, 0) || total !== fleet.reduce((a, b) => a + b, 0)) return { count: 0, ships: null, other: null };

    // 行ごとの候補
    const cand = [];
    for (let r = 0; r < n; r++) {
        const list = [];
        for (let m = 0; m < 1 << n; m++) {
            if (POP[m] !== rows[r] || (m & forced.water[r]) || (m & forced.ship[r]) !== forced.ship[r]) continue;
            const run = maxHorizontalRun(m, n);
            if (run > maxLen) continue;
            list.push(m);
        }
        cand.push(list);
    }
    const pieces = [];
    givens.forEach((g, i) => { if (g >= G_SINGLE) pieces.push([i, g]); });

    const colRem = cols.slice();
    const masks = new Array(n).fill(0);
    const found = [];
    const toShips = () => {
        const ships = new Array(n * n).fill(0);
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) ships[r * n + c] = (masks[r] >> c) & 1;
        return ships;
    };
    // 行 prev の船のうち、行 mask で終わるものを数える。horizontal：mask の横の船
    const tally = (prev, mask, runV, cnt) => {
        for (let c = 0; c < n; c++) {
            if (((prev >> c) & 1) && !((mask >> c) & 1)) {
                const v = runV[c];
                if (v >= 2) cnt[v]++;
                else if (!((prev >> (c - 1)) & 1) && !((prev >> (c + 1)) & 1)) cnt[1]++;
            }
        }
        let run = 0;
        for (let c = 0; c <= n; c++) {
            if (c < n && ((mask >> c) & 1)) run++;
            else { if (run >= 2) cnt[run]++; run = 0; }
        }
        for (let L = 1; L <= maxLen; L++) if (cnt[L] > (counts[L] ?? 0)) return false;
        return true;
    };
    const rec = (r, prev, runV, cnt) => {
        if (found.length >= limit) return;
        if (r === n) {
            const cnt2 = cnt.slice();
            if (!tally(prev, 0, runV, cnt2)) return;
            for (let L = 1; L <= maxLen; L++) if (cnt2[L] !== (counts[L] ?? 0)) return;
            const isShip = (i) => (masks[Math.floor(i / n)] >> (i % n)) & 1;
            for (const [i, g] of pieces) if (pieceAt(isShip, n, Math.floor(i / n), i % n) !== g) return;
            found.push(toShips());
            return;
        }
        const need = n - 1 - r;
        for (const mask of cand[r]) {
            if (mask & ((prev << 1) | (prev >> 1))) continue;
            let bad = false;
            for (let c = 0; c < n; c++) {
                if ((mask >> c) & 1) colRem[c]--;
                if (colRem[c] < 0 || colRem[c] > need) bad = true;
            }
            if (!bad) {
                const nextRun = new Array(n);
                for (let c = 0; c < n; c++) {
                    nextRun[c] = ((mask >> c) & 1) ? (((prev >> c) & 1) ? runV[c] + 1 : 1) : 0;
                    if (nextRun[c] > maxLen) bad = true;
                }
                const cnt2 = cnt.slice();
                if (!bad && tally(prev, mask, runV, cnt2)) {
                    masks[r] = mask;
                    rec(r + 1, mask, nextRun, cnt2);
                }
            }
            for (let c = 0; c < n; c++) if ((mask >> c) & 1) colRem[c]++;
            if (found.length >= limit) return;
        }
        masks[r] = 0;
    };
    rec(0, 0, new Array(n).fill(0), new Array(maxLen + 2).fill(0));
    return { count: found.length, ships: found[0] ?? null, other: found[1] ?? null };
}

// ---------- 状態の見方・判定 ----------

/**
 * いまの盤を読む。船のマス（ヒントの船と、船の印）・水のマス（ヒントの水と、水の印）・行列の数・
 * いまの時点でまちがいのマス（errors）・解けているか（solved）
 */
export function analyze(puzzle, marks) {
    const n = puzzle.size;
    const { rows, cols, fleet, givens } = puzzle;
    const counts = fleetCounts(fleet);
    const maxLen = maxLength(fleet);
    const ship = new Uint8Array(n * n);
    const water = new Uint8Array(n * n);
    for (let i = 0; i < n * n; i++) {
        const g = givens[i];
        if (g === G_WATER) water[i] = 1;
        else if (g >= G_SINGLE) ship[i] = 1;
        else if (marks[i] === SHIP) ship[i] = 1;
        else if (marks[i] === WATER) water[i] = 1;
    }
    const rowCount = new Array(n).fill(0);
    const colCount = new Array(n).fill(0);
    for (let i = 0; i < n * n; i++) if (ship[i]) { rowCount[Math.floor(i / n)]++; colCount[i % n]++; }
    const errors = new Set();
    const faults = new Set(); // 反している決まり（errorReason が1つ選ぶ）
    const inside = (r, c) => r >= 0 && c >= 0 && r < n && c < n;

    // 斜めに接する船
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (!ship[r * n + c]) continue;
        for (const [dr, dc] of [[1, -1], [1, 1]]) {
            if (inside(r + dr, c + dc) && ship[(r + dr) * n + c + dc]) { faults.add('diagonal'); errors.add(r * n + c); errors.add((r + dr) * n + c + dc); }
        }
    }
    // 行・列の数を超えている
    for (let r = 0; r < n; r++) if (rowCount[r] > rows[r]) for (let c = 0; c < n; c++) if (ship[r * n + c]) { faults.add('row'); errors.add(r * n + c); }
    for (let c = 0; c < n; c++) if (colCount[c] > cols[c]) for (let r = 0; r < n; r++) if (ship[r * n + c]) { faults.add('col'); errors.add(r * n + c); }

    // 船（つながった船のマス）
    const seen = new Uint8Array(n * n);
    const comps = [];
    for (let i = 0; i < n * n; i++) {
        if (!ship[i] || seen[i]) continue;
        const cells = [];
        const stack = [i];
        seen[i] = 1;
        while (stack.length) {
            const cur = stack.pop();
            cells.push(cur);
            const r = Math.floor(cur / n);
            const c = cur % n;
            for (let d = 0; d < 4; d++) {
                const rr = r + DR[d];
                const cc = c + DC[d];
                if (inside(rr, cc) && ship[rr * n + cc] && !seen[rr * n + cc]) { seen[rr * n + cc] = 1; stack.push(rr * n + cc); }
            }
        }
        comps.push(cells);
    }
    // もう伸びられない船か（両はしが水か盤のはし、または伸ばす先の行・列がもう数いっぱい）
    const canGrowTo = (r, c) => inside(r, c) && !water[r * n + c] && rowCount[r] < rows[r] && colCount[c] < cols[c];
    const closedCount = [];
    const closedComps = [];
    for (const cells of comps) {
        const length = cells.length;
        if (length > maxLen) { faults.add('long'); cells.forEach(cell => errors.add(cell)); continue; }
        const rs = cells.map(cell => Math.floor(cell / n));
        const cs = cells.map(cell => cell % n);
        const straight = new Set(rs).size === 1 || new Set(cs).size === 1;
        if (!straight) { faults.add('diagonal'); cells.forEach(cell => errors.add(cell)); continue; }
        const horizontal = length > 1 && new Set(rs).size === 1;
        const vertical = length > 1 && !horizontal;
        const r0 = Math.min(...rs); const r1 = Math.max(...rs);
        const c0 = Math.min(...cs); const c1 = Math.max(...cs);
        let grow = false;
        if (!vertical) grow = grow || canGrowTo(r0, c0 - 1) || canGrowTo(r0, c1 + 1);
        if (!horizontal) grow = grow || canGrowTo(r0 - 1, c0) || canGrowTo(r1 + 1, c0);
        if (!grow) { closedCount[length] = (closedCount[length] ?? 0) + 1; closedComps.push(cells); }
    }
    for (const cells of closedComps) if ((closedCount[cells.length] ?? 0) > (counts[cells.length] ?? 0)) { faults.add('count'); cells.forEach(cell => errors.add(cell)); }

    // ヒントの船の形
    const isShip = (i) => ship[i] === 1;
    let piecesOk = true;
    for (let i = 0; i < n * n; i++) {
        const g = givens[i];
        if (g < G_SINGLE) continue;
        const r = Math.floor(i / n);
        const c = i % n;
        if (pieceAt(isShip, n, r, c) !== g) piecesOk = false;
        const blocked = (d) => { const rr = r + DR[d]; const cc = c + DC[d]; return !inside(rr, cc) || water[rr * n + cc] === 1; };
        const shipAt = (d) => { const rr = r + DR[d]; const cc = c + DC[d]; return inside(rr, cc) && ship[rr * n + cc] === 1; };
        let conflict = false;
        const rule = PIECE_RULES[g];
        if (rule) {
            conflict = rule.need.some(blocked) || rule.forbid.some(shipAt);
        } else {
            const hOk = !blocked(2) && !blocked(3) && !shipAt(0) && !shipAt(1);
            const vOk = !blocked(0) && !blocked(1) && !shipAt(2) && !shipAt(3);
            conflict = !hOk && !vOk;
        }
        if (conflict) {
            faults.add('hint');
            errors.add(i);
            if (rule) for (const d of rule.forbid) if (shipAt(d)) errors.add((r + DR[d]) * n + c + DC[d]);
        }
    }

    let solved = piecesOk && errors.size === 0;
    if (solved) {
        for (let k = 0; k < n; k++) if (rowCount[k] !== rows[k] || colCount[k] !== cols[k]) solved = false;
        const all = [];
        for (const cells of comps) all[cells.length] = (all[cells.length] ?? 0) + 1;
        for (let L = 1; L <= Math.max(maxLen, all.length - 1); L++) if ((all[L] ?? 0) !== (counts[L] ?? 0)) solved = false;
    }
    return { ship, water, rowCount, colCount, errors: [...errors].sort((a, b) => a - b), faults, solved };
}

/**
 * 見つけた船の、長さごとの数（添字が長さ）。まっすぐな船で、両はし（1マスの船は四方）が水か盤の外に決まったものだけを数える。
 * 水は、水の印・水のヒントと、船のヒントの形から水と分かるマス（丸のまわりなど）
 */
export function foundShips(puzzle, marks) {
    const n = puzzle.size;
    const { ship, water } = analyze(puzzle, marks);
    const sea = water.slice();
    puzzle.givens.forEach((g, i) => {
        for (const d of PIECE_RULES[g]?.forbid ?? []) {
            const r = Math.floor(i / n) + DR[d];
            const c = (i % n) + DC[d];
            if (r >= 0 && c >= 0 && r < n && c < n) sea[r * n + c] = 1;
        }
    });
    const isShip = (r, c) => r >= 0 && c >= 0 && r < n && c < n && ship[r * n + c] === 1;
    const isSea = (r, c) => r < 0 || c < 0 || r >= n || c >= n || sea[r * n + c] === 1;
    const found = Array.from({ length: maxLength(puzzle.fleet) + 1 }, () => 0);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        // 船の左上のマスから数える
        if (!isShip(r, c) || isShip(r - 1, c) || isShip(r, c - 1)) continue;
        const [dr, dc] = isShip(r, c + 1) ? [0, 1] : [1, 0];
        let len = 1;
        while (isShip(r + dr * len, c + dc * len)) len++;
        // 曲がってつながる船は数えない
        let straight = true;
        for (let k = 0; k < len; k++) {
            const rr = r + dr * k;
            const cc = c + dc * k;
            if (len > 1 && (isShip(rr + dc, cc + dr) || isShip(rr - dc, cc - dr))) straight = false;
        }
        if (!straight || len >= found.length) continue;
        const closed = len === 1
            ? isSea(r - 1, c) && isSea(r + 1, c) && isSea(r, c - 1) && isSea(r, c + 1)
            : isSea(r - dr, c - dc) && isSea(r + dr * len, c + dc * len);
        if (closed) found[len]++;
    }
    return found;
}

export const judge = (puzzle, state) => {
    const { errors, solved } = analyze(puzzle, state.marks);
    return { solved, errors };
};

// ---------- 理屈で決まるマス（ヒント・先読み） ----------
// 伝播の中では、-1＝まだ・0＝水・1＝船

export function statusOf(puzzle, marks) {
    const n = puzzle.size;
    const st = new Int8Array(n * n).fill(-1);
    for (let i = 0; i < n * n; i++) {
        const g = puzzle.givens[i];
        if (g === G_WATER) st[i] = 0;
        else if (g >= G_SINGLE) st[i] = 1;
        else if (marks[i] === SHIP) st[i] = 1;
        else if (marks[i] === WATER) st[i] = 0;
    }
    return st;
}

const getter = (st, n) => (r, c) => (r < 0 || c < 0 || r >= n || c >= n ? 0 : st[r * n + c]);

// 横・縦に、(r, c) から d 方向へ続く船のマスの数（(r, c) は含まない）
function runLength(get, r, c, d) {
    let k = 0;
    while (get(r + DR[d] * (k + 1), c + DC[d] * (k + 1)) === 1) k++;
    return k;
}

// 船（つながった船のマス）の一覧：{ cells, len, a, b（両はしの先のマス [行, 列]。単独は null）, closed（両はしが水か盤のはしで、もう伸びられない） }
export function runsOf(st, n) {
    const get = getter(st, n);
    const runs = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (st[r * n + c] !== 1) continue;
        const startH = get(r, c - 1) !== 1;
        const startV = get(r - 1, c) !== 1;
        const lenH = startH ? 1 + runLength(get, r, c, 3) : 0;
        const lenV = startV ? 1 + runLength(get, r, c, 1) : 0;
        if (startH && lenH > 1) {
            runs.push({ cells: Array.from({ length: lenH }, (_, k) => r * n + c + k), len: lenH, a: [r, c - 1], b: [r, c + lenH], closed: get(r, c - 1) === 0 && get(r, c + lenH) === 0 });
        } else if (startV && lenV > 1) {
            runs.push({ cells: Array.from({ length: lenV }, (_, k) => (r + k) * n + c), len: lenV, a: [r - 1, c], b: [r + lenV, c], closed: get(r - 1, c) === 0 && get(r + lenV, c) === 0 });
        } else if (startH && startV && lenH === 1 && lenV === 1) {
            runs.push({ cells: [r * n + c], len: 1, a: null, b: null, closed: get(r, c - 1) === 0 && get(r, c + 1) === 0 && get(r - 1, c) === 0 && get(r + 1, c) === 0 });
        }
    }
    return runs;
}

// 見つかった船（もう伸びられない船）の長さごとの数と、まだ残っている中でいちばん長い船の長さ
function fleetInfo(puzzle, st) {
    const counts = fleetCounts(puzzle.fleet);
    const closed = [];
    for (const run of runsOf(st, puzzle.size)) if (run.closed) closed[run.len] = (closed[run.len] ?? 0) + 1;
    let avail = 0;
    for (let L = counts.length - 1; L >= 1; L--) if ((counts[L] ?? 0) > (closed[L] ?? 0)) { avail = L; break; }
    return { counts, closed, avail };
}

/**
 * 1つの理屈で決まるマスの一覧：[{ cell, value（1 船・0 水）, rule, from（理由になるマス）, ... }]
 *   diag 船の斜めは水／ortho 横（縦）につながった船の縦（横）は水／line-full 行・列がいっぱいで残りは水／
 *   line-rest 行・列の残りが全部船／piece ヒントの船の形から／maxlen いちばん長い船の長さに届いたので両はしは水／
 *   toolong ここに船を置くと、まだ残っているどの船より長くなる／must-grow この長さの船は全部見つかっているので、伸びる
 */
export function directDeductions(puzzle, st) {
    const n = puzzle.size;
    const get = getter(st, n);
    const { rows, cols, givens } = puzzle;
    const { counts, closed, avail: maxLen } = fleetInfo(puzzle, st);
    const out = [];
    const taken = new Set();
    const add = (r, c, value, item) => {
        if (r < 0 || c < 0 || r >= n || c >= n || st[r * n + c] !== -1 || taken.has(r * n + c)) return;
        taken.add(r * n + c);
        out.push({ cell: r * n + c, value, from: [], ...item });
    };

    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const i = r * n + c;
        if (st[i] === 1) {
            for (const [dr, dc] of DIAG) add(r + dr, c + dc, 0, { rule: 'diag', from: [i] });
            const hasH = get(r, c - 1) === 1 || get(r, c + 1) === 1;
            const hasV = get(r - 1, c) === 1 || get(r + 1, c) === 1;
            const mate = (a, b) => (get(r + a, c + b) === 1 ? (r + a) * n + c + b : -1);
            if (hasH) {
                const from = [i, mate(0, -1) >= 0 ? mate(0, -1) : mate(0, 1)];
                add(r - 1, c, 0, { rule: 'ortho', dir: 'h', from }); add(r + 1, c, 0, { rule: 'ortho', dir: 'h', from });
            }
            if (hasV) {
                const from = [i, mate(-1, 0) >= 0 ? mate(-1, 0) : mate(1, 0)];
                add(r, c - 1, 0, { rule: 'ortho', dir: 'v', from }); add(r, c + 1, 0, { rule: 'ortho', dir: 'v', from });
            }
            // いちばん長い船に届いた
            for (const [d0, d1] of [[2, 3], [0, 1]]) {
                const a = runLength(get, r, c, d0);
                const b = runLength(get, r, c, d1);
                if (a === 0 && a + b + 1 === maxLen) {
                    const from = [];
                    for (let k = 0; k <= b; k++) from.push((r + DR[d1] * k) * n + c + DC[d1] * k);
                    add(r + DR[d0], c + DC[d0], 0, { rule: 'maxlen', n: maxLen, from });
                    add(r + DR[d1] * (b + 1), c + DC[d1] * (b + 1), 0, { rule: 'maxlen', n: maxLen, from });
                }
            }
            // ヒントの船の形
            const g = givens[i];
            if (g >= G_SINGLE) {
                const rule = PIECE_RULES[g];
                if (rule) {
                    for (const d of rule.need) add(r + DR[d], c + DC[d], 1, { rule: 'piece', piece: g, from: [i] });
                    for (const d of rule.forbid) add(r + DR[d], c + DC[d], 0, { rule: 'piece', piece: g, from: [i] });
                } else {
                    const blocked = (d) => get(r + DR[d], c + DC[d]) === 0;
                    const isShip = (d) => get(r + DR[d], c + DC[d]) === 1;
                    const hOk = !blocked(2) && !blocked(3) && !isShip(0) && !isShip(1);
                    const vOk = !blocked(0) && !blocked(1) && !isShip(2) && !isShip(3);
                    if (hOk && !vOk) {
                        add(r, c - 1, 1, { rule: 'piece', piece: g, from: [i] }); add(r, c + 1, 1, { rule: 'piece', piece: g, from: [i] });
                        add(r - 1, c, 0, { rule: 'piece', piece: g, from: [i] }); add(r + 1, c, 0, { rule: 'piece', piece: g, from: [i] });
                    } else if (vOk && !hOk) {
                        add(r - 1, c, 1, { rule: 'piece', piece: g, from: [i] }); add(r + 1, c, 1, { rule: 'piece', piece: g, from: [i] });
                        add(r, c - 1, 0, { rule: 'piece', piece: g, from: [i] }); add(r, c + 1, 0, { rule: 'piece', piece: g, from: [i] });
                    }
                }
            }
        } else if (st[i] === -1) {
            // ここに船を置くと、いちばん長い船より長くなる
            const lr = runLength(get, r, c, 2) + 1 + runLength(get, r, c, 3);
            const ud = runLength(get, r, c, 0) + 1 + runLength(get, r, c, 1);
            if (lr > maxLen) {
                const from = [];
                for (const d of [2, 3]) for (let k = 1; k <= runLength(get, r, c, d); k++) from.push((r + DR[d] * k) * n + c + DC[d] * k);
                add(r, c, 0, { rule: 'toolong', n: maxLen, from });
            } else if (ud > maxLen) {
                const from = [];
                for (const d of [0, 1]) for (let k = 1; k <= runLength(get, r, c, d); k++) from.push((r + DR[d] * k) * n + c + DC[d] * k);
                add(r, c, 0, { rule: 'toolong', n: maxLen, from });
            }
        }
    }
    // 行・列
    for (let r = 0; r < n; r++) {
        let ships = 0; let unknown = 0;
        for (let c = 0; c < n; c++) { if (st[r * n + c] === 1) ships++; else if (st[r * n + c] === -1) unknown++; }
        if (!unknown) continue;
        const cellsOf = Array.from({ length: n }, (_, c) => r * n + c);
        if (ships === rows[r]) for (let c = 0; c < n; c++) add(r, c, 0, { rule: 'line-full', line: 'row', index: r, n: rows[r], from: cellsOf.filter(i => st[i] === 1) });
        else if (ships + unknown === rows[r]) for (let c = 0; c < n; c++) add(r, c, 1, { rule: 'line-rest', line: 'row', index: r, n: rows[r], from: [] });
    }
    for (let c = 0; c < n; c++) {
        let ships = 0; let unknown = 0;
        for (let r = 0; r < n; r++) { if (st[r * n + c] === 1) ships++; else if (st[r * n + c] === -1) unknown++; }
        if (!unknown) continue;
        const cellsOf = Array.from({ length: n }, (_, r) => r * n + c);
        if (ships === cols[c]) for (let r = 0; r < n; r++) add(r, c, 0, { rule: 'line-full', line: 'col', index: c, n: cols[c], from: cellsOf.filter(i => st[i] === 1) });
        else if (ships + unknown === cols[c]) for (let r = 0; r < n; r++) add(r, c, 1, { rule: 'line-rest', line: 'col', index: c, n: cols[c], from: [] });
    }

    // 長さの合う船は全部見つかっているので、この船は伸びる。伸ばせる先が1つだけなら、そこは船
    for (const run of runsOf(st, n)) {
        if (run.closed || (counts[run.len] ?? 0) > (closed[run.len] ?? 0)) continue;
        if (run.len === 1) {
            const [r, c] = [Math.floor(run.cells[0] / n), run.cells[0] % n];
            const open = [0, 1, 2, 3].filter(d => get(r + DR[d], c + DC[d]) === -1);
            if (open.length === 1) add(r + DR[open[0]], c + DC[open[0]], 1, { rule: 'must-grow', n: run.len, from: run.cells });
        } else {
            const ends = [run.a, run.b].filter(([r, c]) => get(r, c) === -1);
            if (ends.length === 1) add(ends[0][0], ends[0][1], 1, { rule: 'must-grow', n: run.len, from: run.cells });
        }
    }
    return out;
}

// 矛盾（いまの分かっているマスだけで、ルールが守れなくなっている）。なければ null。kind：adjacent・line・toolong・fleet・piece
export function contradiction(puzzle, st) {
    const n = puzzle.size;
    const get = getter(st, n);
    const { rows, cols, givens } = puzzle;
    const counts = fleetCounts(puzzle.fleet);
    const maxLen = maxLength(puzzle.fleet);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (st[r * n + c] !== 1) continue;
        if (get(r + 1, c - 1) === 1 || get(r + 1, c + 1) === 1) return 'adjacent';
    }
    for (let k = 0; k < n; k++) {
        let rs = 0; let ru = 0; let cs = 0; let cu = 0;
        for (let j = 0; j < n; j++) {
            const a = st[k * n + j]; const b = st[j * n + k];
            if (a === 1) rs++; else if (a === -1) ru++;
            if (b === 1) cs++; else if (b === -1) cu++;
        }
        if (rs > rows[k] || rs + ru < rows[k] || cs > cols[k] || cs + cu < cols[k]) return 'line';
    }
    const { avail } = fleetInfo(puzzle, st);
    if (runsOf(st, n).some(run => !run.closed && run.len > avail)) return 'toolong';
    const closed = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (st[r * n + c] !== 1) continue;
        // 左・上が船なら、その船の端ではない
        const startH = get(r, c - 1) !== 1;
        const startV = get(r - 1, c) !== 1;
        if (startH) {
            const len = 1 + runLength(get, r, c, 3);
            if (len > maxLen) return 'toolong';
            if (len > 1 && get(r, c - 1) === 0 && get(r, c + len) === 0) { closed[len] = (closed[len] ?? 0) + 1; if (closed[len] > (counts[len] ?? 0)) return 'fleet'; }
        }
        if (startV) {
            const len = 1 + runLength(get, r, c, 1);
            if (len > maxLen) return 'toolong';
            if (len > 1 && get(r - 1, c) === 0 && get(r + len, c) === 0) { closed[len] = (closed[len] ?? 0) + 1; if (closed[len] > (counts[len] ?? 0)) return 'fleet'; }
        }
        if (startH && startV && get(r, c + 1) !== 1 && get(r + 1, c) !== 1) {
            // 単独で閉じた船（まわり4方向が水か盤のはし）
            if (get(r, c - 1) === 0 && get(r - 1, c) === 0 && get(r, c + 1) === 0 && get(r + 1, c) === 0) {
                closed[1] = (closed[1] ?? 0) + 1;
                if (closed[1] > (counts[1] ?? 0)) return 'fleet';
            }
        }
    }
    for (let i = 0; i < n * n; i++) {
        const g = givens[i];
        if (g < G_SINGLE) continue;
        const r = Math.floor(i / n);
        const c = i % n;
        const rule = PIECE_RULES[g];
        const water = (d) => get(r + DR[d], c + DC[d]) === 0;
        const ship = (d) => get(r + DR[d], c + DC[d]) === 1;
        if (rule) {
            if (rule.need.some(water) || rule.forbid.some(ship)) return 'piece';
        } else {
            const hOk = !water(2) && !water(3) && !ship(0) && !ship(1);
            const vOk = !water(0) && !water(1) && !ship(2) && !ship(3);
            if (!hOk && !vOk) return 'piece';
        }
    }
    return null;
}

// 決まるマスを繰り返し当てはめる。矛盾したら kind を返す。st は書き換える
export function propagate(puzzle, st) {
    for (let guard = 0; guard < 400; guard++) {
        const bad = contradiction(puzzle, st);
        if (bad) return bad;
        const found = directDeductions(puzzle, st);
        if (!found.length) return null;
        for (const item of found) st[item.cell] = item.value;
    }
    return null;
}

// 先読み：ここを船（水）とすると矛盾する、で決まるマス。{ cell, value, kind } か null
export function lookaheadDeduction(puzzle, st) {
    const n = puzzle.size;
    let waterFound = null;
    for (let i = 0; i < n * n; i++) {
        if (st[i] !== -1) continue;
        for (const value of [1, 0]) {
            const copy = Int8Array.from(st);
            copy[i] = value;
            const kind = propagate(puzzle, copy);
            if (kind) {
                const item = { cell: i, value: 1 - value, kind };
                if (item.value === 1) return item;
                waterFound ??= item;
            }
        }
    }
    return waterFound;
}

// 何も書いていない盤から、理屈（と先読み）だけで解けるか。{ solved, st（止まったときの状態）, looks（先読みを使った回数） }
export function logicSolve(puzzle, marks = null) {
    const st = statusOf(puzzle, marks ?? new Array(puzzle.size * puzzle.size).fill(0));
    let looks = 0;
    for (let guard = 0; guard < puzzle.size * puzzle.size + 5; guard++) {
        if (propagate(puzzle, st)) return { solved: false, st, looks };
        if (!st.includes(-1)) return { solved: true, st, looks };
        const found = lookaheadDeduction(puzzle, st);
        if (!found) return { solved: false, st, looks };
        st[found.cell] = found.value;
        looks++;
    }
    return { solved: false, st, looks };
}

const solutionCache = new WeakMap();
// 答え：マスごとの 0/1（1 が船）。なければ null
export function solutionShips(puzzle) {
    if (!solutionCache.has(puzzle)) solutionCache.set(puzzle, countSolutions(puzzle, 1).ships);
    return solutionCache.get(puzzle);
}

// ---------- 問題の作り方 ----------

// 船を、互いに（斜めでも）接しないように、ランダムに置く。置けなければ null
function placeFleet(size, fleet, random) {
    const ship = new Array(size * size).fill(0);
    for (const length of fleet) {
        let placed = false;
        for (let attempt = 0; attempt < 300 && !placed; attempt++) {
            const horizontal = length === 1 || random() < 0.5;
            const r = randomInt(random, horizontal ? size : size - length + 1);
            const c = randomInt(random, horizontal ? size - length + 1 : size);
            const cells = Array.from({ length }, (_, k) => (horizontal ? r * size + c + k : (r + k) * size + c));
            const free = cells.every(cell => {
                const cr = Math.floor(cell / size);
                const cc = cell % size;
                for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                    const rr = cr + dr; const ccc = cc + dc;
                    if (rr >= 0 && ccc >= 0 && rr < size && ccc < size && ship[rr * size + ccc]) return false;
                }
                return true;
            });
            if (free) { cells.forEach(cell => { ship[cell] = 1; }); placed = true; }
        }
        if (!placed) return null;
    }
    return ship;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const { size, fleet } = spec;
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    for (let round = 0; round < 200; round++) {
        const ship = placeFleet(size, fleet, random);
        if (!ship) continue;
        const rows = Array.from({ length: size }, (_, r) => { let s = 0; for (let c = 0; c < size; c++) s += ship[r * size + c]; return s; });
        const cols = Array.from({ length: size }, (_, c) => { let s = 0; for (let r = 0; r < size; r++) s += ship[r * size + c]; return s; });
        const isShip = (i) => ship[i] === 1;
        const truth = (i) => (ship[i] ? pieceAt(isShip, size, Math.floor(i / size), i % size) : G_WATER);
        const puzzle = { size, rows, cols, fleet: fleet.slice(), givens: new Array(size * size).fill(0) };
        // はじめに、船のマスのヒントをいくつか置く
        const shipCells = shuffle(ship.map((v, i) => i).filter(i => ship[i]), random);
        for (const cell of shipCells.slice(0, spec.minGivens - 2)) puzzle.givens[cell] = truth(cell);
        // 解が1つになるまで、2つの解が食い違うマスのヒントを足す
        let result = countSolutions(puzzle, 2);
        let guard = 0;
        while (result.count > 1 && guard++ < size * size) {
            const diff = [];
            for (let i = 0; i < size * size; i++) if (result.ships[i] !== result.other[i] && puzzle.givens[i] === 0) diff.push(i);
            if (!diff.length) break;
            const cell = diff[randomInt(random, diff.length)];
            puzzle.givens[cell] = truth(cell);
            result = countSolutions(puzzle, 2);
        }
        if (result.count !== 1) continue;
        // 理屈と先読みだけで解けるまで、止まった盤の決まっていないマスのヒントを足す（船のマスのヒントを多めに）
        for (let extra = 0; extra < size * size; extra++) {
            const { solved, st } = logicSolve(puzzle);
            if (solved) break;
            const open = [];
            for (let i = 0; i < size * size; i++) if (st[i] === -1 && puzzle.givens[i] === 0) open.push(i);
            if (!open.length) break;
            const ships = open.filter(i => ship[i]);
            const pool = ships.length && random() < 0.7 ? ships : open;
            const cell = pool[randomInt(random, pool.length)];
            puzzle.givens[cell] = truth(cell);
        }
        if (!logicSolve(puzzle).solved) continue;
        // ヒントを、理屈で解けるまま、下限の数まで減らす。足りなければ、船のマスを多めに足す
        const given = () => puzzle.givens.filter(g => g !== 0).length;
        for (const cell of shuffle(puzzle.givens.map((g, i) => i).filter(i => puzzle.givens[i] !== 0), random)) {
            if (given() <= spec.minGivens) break;
            const keep = puzzle.givens[cell];
            puzzle.givens[cell] = 0;
            if (countSolutions(puzzle, 2).count !== 1 || !logicSolve(puzzle).solved) puzzle.givens[cell] = keep;
        }
        while (given() < spec.minGivens) {
            const open = [];
            for (let i = 0; i < size * size; i++) if (puzzle.givens[i] === 0) open.push(i);
            const ships = open.filter(i => ship[i]);
            const pool = ships.length && random() < 0.75 ? ships : open;
            const cell = pool[randomInt(random, pool.length)];
            puzzle.givens[cell] = truth(cell);
        }
        return puzzle;
    }
    throw new Error('問題を作れませんでした');
}

const FAULT_TEXTS = [
    ['diagonal', '船が斜めに接しています'],
    ['row', '行の船のマスが、数字より多いです'],
    ['col', '列の船のマスが、数字より多いです'],
    ['long', '船が長すぎます'],
    ['count', '同じ長さの船が多すぎます'],
    ['hint', 'ヒントの船の形と合いません']
];

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const { faults } = analyze(puzzle, state.marks);
    return FAULT_TEXTS.find(([name]) => faults.has(name))?.[1] ?? null;
}
