/**
 * スタチューパークのロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題 puzzle = { width, height, clues, pieces }
 *   clues   マスごとの丸（0 なし・1 黒丸＝必ず塗る・2 白丸＝塗らない）。左上から行ごと
 *   pieces  使うテトロミノの形の ID の配列（I・L・O・T・S のうち。同じ形は2つ使わない）。盤の下に一覧で示す
 * 状態 state = { cells }  マスごとの印（0 なし・1 塗った・2 白い印「・」）。丸のマスは印を付けられない（いつも丸のとおり）
 * 入力 input = { cells: [マスの番号…], value: 0 | 1 | 2 }
 *
 * ルール：塗ったマス（黒丸を含む）は、一覧のテトロミノ（回してよい・裏返してよい）の形に1つずつまとまり、
 * テトロミノどうしは、たて・よこに接してはいけない（ななめはよい）。塗らないマスはすべて、たて・よこにつながる
 */

import { createRandom, shuffle } from '../../random.js';

export const EMPTY = 0;
export const PAINT = 1;
export const DOT = 2;

export const CLUE_NONE = 0;
export const CLUE_BLACK = 1;
export const CLUE_WHITE = 2;

export const PIECE_IDS = ['I', 'L', 'O', 'T', 'S'];

// 形の元の姿（[x, y] の4マス）
export const BASE_SHAPES = {
    I: [[0, 0], [1, 0], [2, 0], [3, 0]],
    L: [[0, 0], [0, 1], [0, 2], [1, 2]],
    O: [[0, 0], [1, 0], [0, 1], [1, 1]],
    T: [[0, 0], [1, 0], [2, 0], [1, 1]],
    S: [[1, 0], [2, 0], [0, 1], [1, 1]]
};

export const PIECE_NAMES = { I: 'I（まっすぐ）', L: 'L', O: 'O（正方形）', T: 'T', S: 'S（Z）' };

// 難しさごと：盤の大きさ・使う形の数
export const SPECS = {
    easy: { size: 5, count: 3 },
    normal: { size: 6, count: 4 },
    hard: { size: 7, count: 5 }
};

const normalize = (cells) => {
    const minX = Math.min(...cells.map(c => c[0]));
    const minY = Math.min(...cells.map(c => c[1]));
    return cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
};
const keyOf = (cells) => normalize(cells).map(c => c.join(',')).join(';');

// 形ごとの向き（回す・裏返すで重なるものは1つ）
export const ORIENTATIONS = {};
const TYPE_OF_KEY = new Map();
for (const id of PIECE_IDS) {
    const seen = new Map();
    let cells = BASE_SHAPES[id];
    for (let flip = 0; flip < 2; flip++) {
        for (let turn = 0; turn < 4; turn++) {
            seen.set(keyOf(cells), normalize(cells));
            cells = cells.map(([x, y]) => [-y, x]);
        }
        cells = cells.map(([x, y]) => [-x, y]);
    }
    ORIENTATIONS[id] = [...seen.values()];
    for (const key of seen.keys()) TYPE_OF_KEY.set(key, id);
}

/** 4マス（[x, y] の配列）の形の ID。テトロミノでなければ null */
export const shapeIdOf = (cells) => (cells.length === 4 ? TYPE_OF_KEY.get(keyOf(cells)) ?? null : null);

export const neighborsOf = (() => {
    const cache = new Map();
    return (width, height) => {
        const key = `${width}x${height}`;
        if (!cache.has(key)) {
            const list = [];
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const next = [];
                    if (y > 0) next.push((y - 1) * width + x);
                    if (x > 0) next.push(y * width + x - 1);
                    if (x < width - 1) next.push(y * width + x + 1);
                    if (y < height - 1) next.push((y + 1) * width + x);
                    list.push(next);
                }
            }
            cache.set(key, list);
        }
        return cache.get(key);
    };
})();

// 盤の上のすべての置き方：{ type, cells, halo（たて・よこに接するマス） }。形ごとの配列
const placementCache = new Map();
export function placementsFor(width, height) {
    const key = `${width}x${height}`;
    if (placementCache.has(key)) return placementCache.get(key);
    const nb = neighborsOf(width, height);
    const result = {};
    for (const id of PIECE_IDS) {
        const list = [];
        for (const shape of ORIENTATIONS[id]) {
            const w = Math.max(...shape.map(c => c[0])) + 1;
            const h = Math.max(...shape.map(c => c[1])) + 1;
            for (let oy = 0; oy + h <= height; oy++) {
                for (let ox = 0; ox + w <= width; ox++) {
                    const cells = shape.map(([x, y]) => (oy + y) * width + ox + x);
                    const set = new Set(cells);
                    const halo = [...new Set(cells.flatMap(c => nb[c]).filter(c => !set.has(c)))];
                    list.push({ type: id, cells, halo });
                }
            }
        }
        result[id] = list;
    }
    placementCache.set(key, result);
    return result;
}

export function validPuzzle(puzzle) {
    if (!puzzle || !Number.isInteger(puzzle.width) || !Number.isInteger(puzzle.height)) return false;
    const { width, height, clues, pieces } = puzzle;
    if (width < 3 || height < 3 || width > 12 || height > 12) return false;
    if (!Array.isArray(clues) || clues.length !== width * height || !clues.every(v => v === 0 || v === 1 || v === 2)) return false;
    if (!Array.isArray(pieces) || !pieces.length || new Set(pieces).size !== pieces.length || !pieces.every(id => PIECE_IDS.includes(id))) return false;
    return pieces.length * 4 <= width * height;
}

// 塗ったマス（黒丸と、塗った印）が 1。白丸のマスは、印があっても塗らない
export const blackGridOf = (puzzle, marks) => puzzle.clues.map((clue, i) => (clue === CLUE_BLACK || (clue === CLUE_NONE && marks[i] === PAINT) ? 1 : 0));

// マスの集まり（isIn が真のマスを、たて・よこのつながりごとに）
export function groupsOf(width, height, isIn) {
    const nb = neighborsOf(width, height);
    const seen = new Set();
    const groups = [];
    for (let start = 0; start < width * height; start++) {
        if (seen.has(start) || !isIn(start)) continue;
        const cells = [start];
        seen.add(start);
        for (let k = 0; k < cells.length; k++) {
            for (const next of nb[cells[k]]) {
                if (!seen.has(next) && isIn(next)) {
                    seen.add(next);
                    cells.push(next);
                }
            }
        }
        groups.push(cells);
    }
    return groups;
}

const shapeOfCells = (width, cells) => shapeIdOf(cells.map(c => [c % width, Math.floor(c / width)]));

/** 塗ったマスのかたまりごとの形（4マスでテトロミノなら ID、そうでなければ null） */
export function blackGroups(puzzle, black) {
    const { width, height } = puzzle;
    return groupsOf(width, height, c => black[c] === 1).map(cells => ({ cells, type: shapeOfCells(width, cells) }));
}

/** 完成の判定：一覧の形が1つずつ・接しない・塗らないマスがつながる・丸のとおり */
export function isSolution(puzzle, black) {
    const { width, height, clues, pieces } = puzzle;
    for (let i = 0; i < clues.length; i++) {
        if ((clues[i] === CLUE_BLACK && !black[i]) || (clues[i] === CLUE_WHITE && black[i])) return false;
    }
    const groups = blackGroups(puzzle, black);
    if (groups.length !== pieces.length) return false;
    const types = groups.map(g => g.type).sort();
    if (types.some((t, i) => t !== [...pieces].sort()[i])) return false;
    return groupsOf(width, height, c => !black[c]).length === 1;
}

/**
 * 解を数える（limit まで）。丸を手がかりに、形ごとの置き方を絞りながら探す
 * 戻り値 { count, grids }（grids は答えの盤＝塗るマスが 1 の配列。limit まで）
 */
export function countSolutions(puzzle, limit = 2) {
    const { width, height, clues, pieces } = puzzle;
    const n = width * height;
    const all = placementsFor(width, height);
    const base = {};
    for (const type of pieces) {
        // 白丸を通る置き方・黒丸に接して黒丸を含まない置き方は、はじめから使えない
        base[type] = all[type].filter(p => p.cells.every(c => clues[c] !== CLUE_WHITE) && p.halo.every(c => clues[c] !== CLUE_BLACK));
    }
    const blackClues = [];
    const whiteClues = [];
    clues.forEach((v, i) => { if (v === CLUE_BLACK) blackClues.push(i); else if (v === CLUE_WHITE) whiteClues.push(i); });
    const nb = neighborsOf(width, height);
    const forb = new Uint8Array(n);
    const black = new Uint8Array(n);
    const grids = [];
    let count = 0;

    // 白丸がすべて、塗られていないマスでつながっているか（塗るマスは増える一方なので、切れたら行き止まり）
    const whiteClueConnected = () => {
        if (whiteClues.length < 2) return true;
        const seen = new Uint8Array(n);
        const stack = [whiteClues[0]];
        seen[whiteClues[0]] = 1;
        let reached = 1;
        while (stack.length) {
            const cell = stack.pop();
            for (const next of nb[cell]) {
                if (seen[next] || black[next]) continue;
                seen[next] = 1;
                if (clues[next] === CLUE_WHITE) reached++;
                stack.push(next);
            }
        }
        return reached === whiteClues.length;
    };
    const whiteAllConnected = () => {
        let start = -1;
        let total = 0;
        for (let i = 0; i < n; i++) if (!black[i]) { total++; if (start < 0) start = i; }
        if (start < 0) return false;
        const seen = new Uint8Array(n);
        const stack = [start];
        seen[start] = 1;
        let reached = 1;
        while (stack.length) {
            const cell = stack.pop();
            for (const next of nb[cell]) {
                if (seen[next] || black[next]) continue;
                seen[next] = 1;
                reached++;
                stack.push(next);
            }
        }
        return reached === total;
    };

    const put = (p, delta) => {
        for (const c of p.cells) { forb[c] += delta; black[c] = delta > 0 ? 1 : 0; }
        for (const c of p.halo) forb[c] += delta;
    };

    const rec = (remaining) => {
        if (count >= limit) return;
        if (!remaining.length) {
            if (blackClues.every(c => black[c]) && whiteAllConnected()) {
                count++;
                grids.push(Array.from(black));
            }
            return;
        }
        const feasible = [];
        let bestSize = Infinity;
        let branch = null; // { kind: 'type', index } | { kind: 'clue', options }
        for (let i = 0; i < remaining.length; i++) {
            const list = base[remaining[i]].filter(p => p.cells.every(c => !forb[c]));
            if (!list.length) return;
            feasible.push(list);
            if (list.length < bestSize) { bestSize = list.length; branch = { type: i }; }
        }
        for (const bc of blackClues) {
            if (black[bc]) continue;
            const options = [];
            for (let i = 0; i < remaining.length; i++) {
                for (const p of feasible[i]) if (p.cells.includes(bc)) options.push([i, p]);
            }
            if (!options.length) return;
            if (options.length < bestSize) { bestSize = options.length; branch = { options }; }
        }
        if (!whiteClueConnected()) return;
        const options = branch.options ?? feasible[branch.type].map(p => [branch.type, p]);
        for (const [i, p] of options) {
            put(p, 1);
            rec(remaining.filter((_, k) => k !== i));
            put(p, -1);
            if (count >= limit) return;
        }
    };
    rec([...pieces]);
    return { count, grids };
}

// ---- 問題を作る ----

// 答えの配置：形をばらばらに置く（たて・よこに接しない）。塗らないマスがつながらなければ作り直す
function makeLayout(spec, random) {
    const { size, count } = spec;
    const all = placementsFor(size, size);
    for (let attempt = 0; attempt < 500; attempt++) {
        const types = shuffle([...PIECE_IDS], random);
        const pieces = types.slice(0, count).sort((a, b) => PIECE_IDS.indexOf(a) - PIECE_IDS.indexOf(b));
        const forb = new Uint8Array(size * size);
        const black = new Array(size * size).fill(0);
        let ok = true;
        for (const type of shuffle([...pieces], random)) {
            const list = all[type].filter(p => p.cells.every(c => !forb[c]));
            if (!list.length) { ok = false; break; }
            const p = list[Math.floor(random() * list.length)];
            p.cells.forEach(c => { forb[c] = 1; black[c] = 1; });
            p.halo.forEach(c => { forb[c] = 1; });
        }
        if (!ok) continue;
        if (groupsOf(size, size, c => !black[c]).length !== 1) continue;
        return { pieces, black };
    }
    throw new Error('配置が作れませんでした');
}

export function generate(seed, difficulty = 'normal', random = null) {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const rand = random ?? createRandom(((seed >>> 0) ^ (difficulty === 'easy' ? 0x1111 : difficulty === 'hard' ? 0x7777 : 0x3333)) >>> 0);
    for (let attempt = 0; attempt < 50; attempt++) {
        const { pieces, black } = makeLayout(spec, rand);
        const n = spec.size * spec.size;
        const puzzle = { width: spec.size, height: spec.size, clues: new Array(n).fill(0), pieces };
        // 解が1つになるまで、別の解と答えが食い違うマスの丸を足す
        let guard = 0;
        for (;;) {
            const { count, grids } = countSolutions(puzzle, 2);
            if (count <= 1) break;
            const other = grids.find(g => g.some((v, i) => v !== black[i]));
            const diff = [];
            other.forEach((v, i) => { if (v !== black[i]) diff.push(i); });
            const cell = diff[Math.floor(rand() * diff.length)];
            puzzle.clues[cell] = black[cell] ? CLUE_BLACK : CLUE_WHITE;
            if (++guard > n) break;
        }
        if (countSolutions(puzzle, 2).count !== 1) continue;
        // 丸を1つずつ外してみて、解が1つのままなら外す（少ない手がかりにする）
        const order = shuffle(puzzle.clues.map((v, i) => (v ? i : -1)).filter(i => i >= 0), rand);
        for (const cell of order) {
            const keep = puzzle.clues[cell];
            puzzle.clues[cell] = 0;
            if (countSolutions(puzzle, 2).count !== 1) puzzle.clues[cell] = keep;
        }
        return puzzle;
    }
    throw new Error('問題が作れませんでした');
}

// ---- 理屈（ヒント） ----

const isKnownWhite = (puzzle, marks, i) => puzzle.clues[i] === CLUE_WHITE || (puzzle.clues[i] === CLUE_NONE && marks[i] === DOT);

// 今の盤と、まだ使える置き方。candidates は puzzle.pieces の並び
function boardOf(puzzle, marks) {
    const { width, height, clues, pieces } = puzzle;
    const all = placementsFor(width, height);
    const black = blackGridOf(puzzle, marks);
    const known = clues.map((clue, i) => isKnownWhite(puzzle, marks, i));
    // 置き方：白いマスを通らず、塗ったマスが接していて外に出ている置き方は使えない
    let candidates = pieces.map(type => all[type].filter(p => p.cells.every(c => !known[c]) && p.halo.every(c => !black[c])));
    // 4マスそろった形は、そこで決まり。その形は、ほかの所には置かない
    for (const cells of groupsOf(width, height, c => black[c] === 1)) {
        if (cells.length !== 4) continue;
        const type = shapeOfCells(width, cells);
        const i = pieces.indexOf(type);
        if (i >= 0) candidates[i] = candidates[i].filter(p => p.cells.every(c => cells.includes(c)));
    }
    return { black, known, candidates };
}

// 盤の行き詰まり：置けない形 { type }、どの形も届かない黒いマス { cell }、分かれてしまう白いマス { split }。なければ null
function stuckOf(puzzle, { black, known, candidates }) {
    const { width, height, pieces } = puzzle;
    const covered = new Uint8Array(width * height);
    for (let i = 0; i < candidates.length; i++) {
        if (!candidates[i].length) return { type: pieces[i] };
        for (const p of candidates[i]) for (const c of p.cells) covered[c] = 1;
    }
    const lone = black.findIndex((v, i) => v && !covered[i]);
    if (lone >= 0) return { cell: lone };
    if (groupsOf(width, height, c => !black[c]).filter(g => g.some(c => known[c])).length > 1) return { split: true };
    return null;
}

// 決まるマスを1つの理屈で探す。{ rule, value, cells, type（根拠の形）, from（根拠の黒いマス） } か null
function ruleStep(puzzle, { black, known, candidates }) {
    const { width, height, pieces } = puzzle;
    const n = width * height;
    const open = (i) => !black[i] && !known[i];
    const flat = candidates.flat();

    const covered = new Uint8Array(n);
    flat.forEach(p => p.cells.forEach(c => { covered[c] = 1; }));
    const none = [];
    for (let i = 0; i < n; i++) if (open(i) && !covered[i]) none.push(i);
    if (none.length) return { rule: 'none', value: DOT, cells: none };

    for (let k = 0; k < candidates.length; k++) {
        const list = candidates[k];
        if (!list.length) continue;
        const common = list[0].cells.filter(c => !black[c] && list.every(p => p.cells.includes(c)));
        if (common.length) return { rule: 'must', value: PAINT, cells: common, type: pieces[k] };
    }
    for (let i = 0; i < n; i++) {
        if (!black[i]) continue;
        const through = flat.filter(p => p.cells.includes(i));
        if (!through.length) continue;
        const common = through[0].cells.filter(c => !black[c] && through.every(p => p.cells.includes(c)));
        if (common.length) return { rule: 'cover', value: PAINT, cells: common, from: i };
        // 黒いマスを含む置き方が、どれもとなりあうマスは、塗れない
        const near = through[0].halo.filter(c => open(c) && through.every(p => p.halo.includes(c)));
        if (near.length) return { rule: 'beside', value: DOT, cells: near, from: i };
    }
    // ある形をどこに置いても、となりあうマスは、塗れない
    for (let k = 0; k < candidates.length; k++) {
        const list = candidates[k];
        if (!list.length) continue;
        const near = list[0].halo.filter(c => open(c) && list.every(p => p.halo.includes(c)));
        if (near.length) return { rule: 'near', value: DOT, cells: near, type: pieces[k] };
    }
    // 白いマスがつながるための決まり：塗ると、白い丸・印が2つ以上のかたまりに分かれるマスは白
    if (known.filter(Boolean).length >= 2) {
        const link = [];
        for (let i = 0; i < n; i++) {
            if (!open(i)) continue;
            const trial = black.slice();
            trial[i] = 1;
            const groups = groupsOf(width, height, c => !trial[c]);
            if (groups.filter(g => g.some(c => known[c])).length > 1) link.push(i);
        }
        if (link.length) return { rule: 'link', value: DOT, cells: link };
    }
    return null;
}

/**
 * 理屈で決まるマスを1つ探す。marks は印の配列（0・1・2）
 * 戻り値 { rule, value（PAINT か DOT）, cells, type, from } か null
 *   none   どのテトロミノの置き方にも入らないマス → 白
 *   must   ある形のどの置き方でも通るマス → 塗る
 *   cover  塗るマスを通る置き方がどれも通るマス → 塗る
 *   beside 塗るマスを通る置き方がどれもとなりあうマス → 白
 *   near   ある形のどの置き方でもとなりあうマス → 白
 *   link   塗ると、白い丸（や白い印）がつながらなくなるマス → 白
 */
export function deduce(puzzle, marks) {
    return ruleStep(puzzle, boardOf(puzzle, marks));
}

// 置くと行き詰まる置き方を除きながら、決まるマスを探す（rule の決まりのほかに pruned: true）
export function deducePruned(puzzle, marks, board = boardOf(puzzle, marks)) {
    for (let round = 0; round < 8; round++) {
        let removed = false;
        for (let k = 0; k < board.candidates.length; k++) {
            const next = board.candidates[k].filter((p) => {
                const black = board.black.slice();
                p.cells.forEach(c => { black[c] = 1; });
                const touches = new Set([...p.cells, ...p.halo]);
                const candidates = board.candidates.map((list, j) => (j === k ? [p] : list.filter(o => o.cells.every(c => !touches.has(c)))));
                return !stuckOf(puzzle, { black, known: board.known, candidates });
            });
            if (next.length < board.candidates[k].length) {
                board.candidates[k] = next;
                removed = true;
            }
        }
        if (!removed) return null;
        const step = ruleStep(puzzle, board);
        if (step) return { ...step, pruned: true };
    }
    return null;
}

/**
 * 1マスを塗る・塗らないと仮に決めて、決まりで進めると行き詰まるマスを探す。いちばん短い手数で行き詰まるものを選ぶ
 * 決まりだけで見つからなければ、行き詰まる置き方を除きながら進めて、もう一度探す
 * 戻り値 { cell, value（決まる方。PAINT か DOT）, stuck（stuckOf の形） } か null
 */
export const deduceTrial = (puzzle, marks) => trial(puzzle, marks, false) ?? trial(puzzle, marks, true);

// これより多くは盤を調べない（ヒントで固まらないように。prune は置き方を除く分だけ重い）
const MAX_BOARDS = { false: 6000, true: 400 };

function trial(puzzle, marks, prune) {
    let left = MAX_BOARDS[prune];
    const n = puzzle.width * puzzle.height;
    let best = null;
    for (let cell = 0; cell < n; cell++) {
        if (puzzle.clues[cell] !== CLUE_NONE || marks[cell] !== EMPTY) continue;
        for (const assumed of [PAINT, DOT]) {
            const test = marks.slice();
            test[cell] = assumed;
            for (let depth = 0; depth < (best ? best.depth : 40) && left > 0; depth++) {
                left--;
                const board = boardOf(puzzle, test);
                const stuck = stuckOf(puzzle, board);
                if (stuck) {
                    best = { cell, value: assumed === PAINT ? DOT : PAINT, stuck, depth };
                    break;
                }
                const step = ruleStep(puzzle, board) ?? (prune ? deducePruned(puzzle, test, board) : null);
                if (!step) break;
                step.cells.forEach(c => { test[c] = step.value; });
            }
        }
        // 重いほうは、最初に見つかったもので決める
        if (best && (prune || best.depth === 0)) break;
    }
    return best;
}

/** 今できているテトロミノの形の ID の集まり（4マスのかたまりで、一覧にある形のうち、1つだけのもの） */
export function formedPieces(puzzle, marks) {
    const groups = blackGroups(puzzle, blackGridOf(puzzle, marks)).filter(g => g.type && puzzle.pieces.includes(g.type));
    const count = {};
    groups.forEach(g => { count[g.type] = (count[g.type] ?? 0) + 1; });
    return new Set(Object.keys(count).filter(t => count[t] === 1));
}
