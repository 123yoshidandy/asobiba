/**
 * もちころのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ width, height, numbers: [0|1.. …] }（数字のマス。0 は数字なし。左上から行ごと）
 * 状態：{ cells: [0|1|2 …] }（0 未定・1 黒（塗ったマス）・2 白の印（塗らないとわかったマス）。数字のマスは 0 のまま）
 * 入力：{ cells: [マスの番号…], value: 0|1|2, v: INPUT_VERSION }（押した・なぞったマスをまとめて同じ値にする。数字のマスは受け付けない）
 *
 * 決まり（ニコリの公式と同じ）：
 *   塗らないマス（白）の、たて・よこのつながり（モチ）は、すべて長方形（正方形を含む）。モチに入る数字は0個か1個で、数字はそのモチのマスの数。
 *   すべてのモチは、角（頂点）を通じてひとつながり。黒は 2×2 にかたまらない。黒のつながりは問わない
 *
 * 解き方の考え方：モチが長方形であることは、「どの 2×2 にも、白がちょうど3つにならない」ことと同じ。
 * モチどうしは辺で接しないので、角でのつながりは、白を8方向にたどって全部に届くことと同じ。
 * 理屈は、弱い順に
 *   number（数字ごとの長方形の置き方に共通するマス）・box（白は長方形に閉じる）→ square（黒を 2×2 にしない）→ link（角でつながる）→ trial（仮に置いて行き詰まる）
 * どれも正しい推論なので、理屈で最後まで解ければ解は1つ。数字のないモチがあっても使える
 */

import { createRandom, randomInt } from '../../random.js';
import { POOL } from './pool.js';

export const EMPTY = 0;
export const WALL = 1;
export const DOT = 2;

// 入力の版。前の版（黒がつながる決まり）の遊びかけは、シードから作り直すと別の問題になり、操作の列が合わない。
// 版のない入力を受け付けないことで、その記録の再生を失敗させ、「続きから」で開かせない（問題の作り方や組を変えたら上げる）
export const INPUT_VERSION = 2;

// 難しさごとの大きさ・モチの大きさの上限（maxArea）・数字のないモチの数（minBlank〜maxBlank）・必要な理屈の強さの範囲（neededLevel の minLevel〜maxLevel）。
// 理屈の強さ：1 number・box／2 square／3 link／4 trial
// pool：前もって作って確かめた組（pool.js）から選ぶ（その場で作ると時間がばらつくため。scripts/build-pool.mjs）
export const SPECS = {
    easy: { size: 5, maxArea: 6, minBlank: 0, maxBlank: 1, minLevel: 1, maxLevel: 2 },
    normal: { size: 7, maxArea: 9, minBlank: 0, maxBlank: 2, minLevel: 3, maxLevel: 3 },
    hard: { size: 9, maxArea: 12, minBlank: 1, maxBlank: 4, minLevel: 3, maxLevel: 4, pool: true }
};

// 答えの盤の値（isSolution・countSolutions）：0 白・1 黒
const WHITE_CELL = 0;
const BLACK_CELL = 1;

// ---------- 盤の形 ----------

const neighborCache = new Map();
export function neighborsOf(width, height) {
    const key = `${width}x${height}`;
    if (!neighborCache.has(key)) {
        neighborCache.set(key, Array.from({ length: width * height }, (_, i) => {
            const r = Math.floor(i / width);
            const c = i % width;
            const list = [];
            if (r > 0) list.push(i - width);
            if (c > 0) list.push(i - 1);
            if (c < width - 1) list.push(i + 1);
            if (r < height - 1) list.push(i + width);
            return list;
        }));
    }
    return neighborCache.get(key);
}

// 2×2 の4マスの組
const squareCache = new Map();
export function squaresOf(width, height) {
    const key = `${width}x${height}`;
    if (!squareCache.has(key)) {
        const list = [];
        for (let r = 0; r + 1 < height; r++) for (let c = 0; c + 1 < width; c++) {
            const i = r * width + c;
            list.push([i, i + 1, i + width, i + width + 1]);
        }
        squareCache.set(key, list);
    }
    return squareCache.get(key);
}

export function validPuzzle(puzzle) {
    return Number.isInteger(puzzle?.width) && Number.isInteger(puzzle.height) && puzzle.width > 0 && puzzle.height > 0
        && puzzle.width <= 30 && puzzle.height <= 30
        && Array.isArray(puzzle.numbers) && puzzle.numbers.length === puzzle.width * puzzle.height
        && puzzle.numbers.every(n => Number.isInteger(n) && n >= 0 && n <= puzzle.width * puzzle.height);
}

// 8方向のとなり（モチの角のつながりをたどる）
const aroundCache = new Map();
export function aroundOf(width, height) {
    const key = `${width}x${height}`;
    if (!aroundCache.has(key)) {
        aroundCache.set(key, Array.from({ length: width * height }, (_, i) => {
            const r = Math.floor(i / width);
            const c = i % width;
            const list = [];
            for (let y = Math.max(0, r - 1); y <= Math.min(height - 1, r + 1); y++) {
                for (let x = Math.max(0, c - 1); x <= Math.min(width - 1, c + 1); x++) if (y !== r || x !== c) list.push(y * width + x);
            }
            return list;
        }));
    }
    return aroundCache.get(key);
}

// 値が同じマスのつながり（member で選んだマス）。{ cells, numbers（数字のマス）, open（となりの選ばれていないマスの数）}
export function groupsOf(puzzle, member) {
    const { width, height, numbers } = puzzle;
    const nb = neighborsOf(width, height);
    const seen = new Uint8Array(numbers.length);
    const list = [];
    for (let start = 0; start < numbers.length; start++) {
        if (seen[start] || !member(start)) continue;
        const group = { cells: [], numbers: [] };
        const stack = [start];
        seen[start] = 1;
        while (stack.length) {
            const cell = stack.pop();
            group.cells.push(cell);
            if (numbers[cell]) group.numbers.push(cell);
            for (const next of nb[cell]) {
                if (!seen[next] && member(next)) {
                    seen[next] = 1;
                    stack.push(next);
                }
            }
        }
        list.push(group);
    }
    return list;
}

// member のマスを8方向にたどったかたまりの一覧（マスの番号の配列）
export function cornerGroups(width, height, member) {
    const around = aroundOf(width, height);
    const seen = new Uint8Array(width * height);
    const list = [];
    for (let start = 0; start < seen.length; start++) {
        if (seen[start] || !member(start)) continue;
        const cells = [start];
        seen[start] = 1;
        for (let k = 0; k < cells.length; k++) {
            for (const next of around[cells[k]]) {
                if (seen[next] || !member(next)) continue;
                seen[next] = 1;
                cells.push(next);
            }
        }
        list.push(cells);
    }
    return list;
}

// 外接する長方形
export function boundsOf(width, cells) {
    let r0 = Infinity; let r1 = -1; let c0 = Infinity; let c1 = -1;
    for (const cell of cells) {
        const r = Math.floor(cell / width);
        const c = cell % width;
        if (r < r0) r0 = r;
        if (r > r1) r1 = r;
        if (c < c0) c0 = c;
        if (c > c1) c1 = c;
    }
    return { r0, c0, r1, c1 };
}

export function cellsOfBounds(width, { r0, c0, r1, c1 }) {
    const cells = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * width + c);
    return cells;
}

export function isRectangle(width, cells) {
    const { r0, c0, r1, c1 } = boundsOf(width, cells);
    return (r1 - r0 + 1) * (c1 - c0 + 1) === cells.length;
}

// 答えの盤（0 白・1 黒）が決まりをすべて満たすか
export function isSolution(puzzle, grid) {
    if (!validPuzzle(puzzle) || !Array.isArray(grid) || grid.length !== puzzle.numbers.length) return false;
    const { width, height, numbers } = puzzle;
    if (numbers.some((n, i) => n && grid[i] !== WHITE_CELL)) return false;
    for (const square of squaresOf(width, height)) if (square.every(c => grid[c] === BLACK_CELL)) return false;
    for (const group of groupsOf(puzzle, c => grid[c] === WHITE_CELL)) {
        if (!isRectangle(width, group.cells) || group.numbers.length > 1) return false;
        if (group.numbers.length && numbers[group.numbers[0]] !== group.cells.length) return false;
    }
    return cornerGroups(width, height, c => grid[c] === WHITE_CELL).length <= 1;
}

// ---------- 数字ごとの長方形の置き方 ----------

// 長方形と、その辺のとなりのマス（border。モチになるなら、ここは黒）
function makeRect(width, height, r0, c0, r1, c1) {
    const border = [];
    for (let c = c0; c <= c1; c++) {
        if (r0 > 0) border.push((r0 - 1) * width + c);
        if (r1 < height - 1) border.push((r1 + 1) * width + c);
    }
    for (let r = r0; r <= r1; r++) {
        if (c0 > 0) border.push(r * width + c0 - 1);
        if (c1 < width - 1) border.push(r * width + c1 + 1);
    }
    return { cells: cellsOfBounds(width, { r0, c0, r1, c1 }), border };
}

// 数字ごとの { cell, n, rects }（数字のマスを含み、ほかの数字を含まず、ほかの数字と辺で接しない長方形）
export function cluesOf(puzzle) {
    const { width, height, numbers } = puzzle;
    const clues = [];
    numbers.forEach((n, cell) => {
        if (!n) return;
        const row = Math.floor(cell / width);
        const col = cell % width;
        const rects = [];
        for (let h = 1; h <= Math.min(n, height); h++) {
            const w = n / h;
            if (n % h || w > width) continue;
            for (let r0 = Math.max(0, row - h + 1); r0 <= Math.min(row, height - h); r0++) {
                for (let c0 = Math.max(0, col - w + 1); c0 <= Math.min(col, width - w); c0++) {
                    const rect = makeRect(width, height, r0, c0, r0 + h - 1, c0 + w - 1);
                    if (rect.cells.every(c => c === cell || !numbers[c]) && rect.border.every(c => !numbers[c])) rects.push(rect);
                }
            }
        }
        clues.push({ cell, n, rects });
    });
    return clues;
}

const rectFits = (rect, board) => rect.cells.every(c => board[c] !== WALL) && rect.border.every(c => board[c] !== DOT);

// 置き方すべてに共通する、中のマス（white）と、外のとなりのマス（black）
function commonCells(rects) {
    const inside = new Set(rects[0].cells);
    const outside = new Set(rects[0].border);
    for (let i = 1; i < rects.length && (inside.size || outside.size); i++) {
        const cells = new Set(rects[i].cells);
        const border = new Set(rects[i].border);
        inside.forEach(c => { if (!cells.has(c)) inside.delete(c); });
        outside.forEach(c => { if (!border.has(c)) outside.delete(c); });
    }
    return { white: [...inside], black: [...outside] };
}

// ---------- 理屈をまとめて当てる（問題作り・解の数え上げ・仮置き） ----------

// 印（状態の cells。なければ空）から、盤（0 未定・1 黒・2 白。数字のマスは白）と、置き方の一覧を作る
export function startBoard(puzzle, marks = null) {
    const board = Uint8Array.from(puzzle.numbers, (n, i) => (n ? DOT : marks?.[i] ?? EMPTY));
    return { width: puzzle.width, height: puzzle.height, board, clues: cluesOf(puzzle) };
}
const copyOf = (work) => ({ ...work, board: work.board.slice(), clues: work.clues.map(clue => ({ ...clue })) });

// 角のつながり：白（数字と印）を全部つなぐのに外せない未定のマスと、白から届かない未定のマス。{ need, cut } か、つながらない白 { lost }
function linkFacts({ width, height, board }) {
    const around = aroundOf(width, height);
    const root = board.indexOf(DOT);
    if (root < 0) return { need: [], cut: [] };
    let whites = 0;
    for (const v of board) if (v === DOT) whites++;
    const order = new Int16Array(board.length);
    const low = new Int16Array(board.length);
    const need = [];
    let clock = 0;
    // 深さ優先でたどり、そのマスを外すと向こう側の白が切り離される所を探す。向こう側の白の数を返す
    const visit = (cell, parent) => {
        order[cell] = low[cell] = ++clock;
        let count = board[cell] === DOT ? 1 : 0;
        let needed = false;
        for (const next of around[cell]) {
            if (next === parent || board[next] === WALL) continue;
            if (order[next]) { low[cell] = Math.min(low[cell], order[next]); continue; }
            const below = visit(next, cell);
            count += below;
            low[cell] = Math.min(low[cell], low[next]);
            if (below && low[next] >= order[cell]) needed = true;
        }
        if (needed && board[cell] === EMPTY) need.push(cell);
        return count;
    };
    const reached = visit(root, -1);
    const missed = [];
    board.forEach((v, cell) => { if (!order[cell] && v !== WALL) missed.push(cell); });
    if (reached < whites) return { lost: missed.filter(cell => board[cell] === DOT) };
    return { need, cut: missed };
}

// 変わらなくなるまで当てる。行き詰まったら { kind, cells }（kind は理屈の名前、cells は行き詰まった所）、そうでなければ null
// work.board と work.clues の置き方を書き換える。level は使う理屈の強さ（1〜3）
export function propagate(work, level = 3) {
    const { width, height, board, clues } = work;
    const squares = squaresOf(width, height);
    let changed = true;
    const set = (cell, value) => { if (board[cell] === EMPTY) { board[cell] = value; changed = true; } };
    while (changed) {
        changed = false;
        for (const clue of clues) {
            const rects = clue.rects.filter(rect => rectFits(rect, board));
            if (!rects.length) return { kind: 'number', cells: [clue.cell] };
            clue.rects = rects;
            const { white, black } = commonCells(rects);
            white.forEach(cell => set(cell, DOT));
            black.forEach(cell => set(cell, WALL));
        }
        for (const square of squares) {
            let white = 0; let black = 0; let open = -1;
            for (const cell of square) {
                if (board[cell] === DOT) white++;
                else if (board[cell] === WALL) black++;
                else open = cell;
            }
            if (black === 4) return { kind: 'square', cells: square };
            if (white === 3 && black) return { kind: 'box', cells: square };
            if (white === 3 && open >= 0) set(open, DOT);
            else if (white === 2 && black === 1) set(open, WALL);
            else if (level >= 2 && black === 3 && open >= 0) set(open, DOT);
        }
        if (changed || level < 3) continue;
        const { need, cut, lost } = linkFacts(work);
        if (lost) return { kind: 'link', cells: lost };
        need.forEach(cell => set(cell, DOT));
        cut.forEach(cell => set(cell, WALL));
    }
    return null;
}

const isFull = (work) => !work.board.includes(EMPTY);
const gridOf = (work) => Array.from(work.board, v => (v === WALL ? BLACK_CELL : WHITE_CELL));

// 未定のマスを1つずつ仮に置き、行き詰まれば逆に決める。決まったら true
function trialPass(work) {
    let found = false;
    for (let cell = 0; cell < work.board.length; cell++) {
        for (const value of [WALL, DOT]) {
            if (work.board[cell] !== EMPTY) break;
            const trial = copyOf(work);
            trial.board[cell] = value;
            if (!propagate(trial)) continue;
            work.board[cell] = value === WALL ? DOT : WALL;
            if (propagate(work)) return false;
            found = true;
        }
    }
    return found;
}

// 理屈だけで解く（level は 1〜4。4 は仮置きも使う）。解けたら答えの盤、解けなければ null
export function logicSolve(puzzle, level = 4) {
    const work = startBoard(puzzle);
    if (propagate(work, Math.min(level, 3))) return null;
    while (!isFull(work)) if (level < 4 || !trialPass(work)) return null;
    const grid = gridOf(work);
    return isSolution(puzzle, grid) ? grid : null;
}

// 必要な理屈の強さ（1〜4。解けなければ -1）
export function neededLevel(puzzle) {
    for (const level of [1, 2, 3, 4]) if (logicSolve(puzzle, level)) return level;
    return -1;
}

// ---------- 数え上げ（解の数） ----------

// 解を limit 個まで探す。{ count, grid（1つ目の解）, grids（見つけた解すべて）}
export function countSolutions(puzzle, limit = 2) {
    const grids = [];
    const search = (work) => {
        if (propagate(work)) return;
        if (isFull(work)) {
            const grid = gridOf(work);
            if (isSolution(puzzle, grid)) grids.push(grid);
            return;
        }
        // 置き方の少ない数字があれば、その置き方で分ける。なければ、まわりの決まっている未定のマスを、黒と白で分ける
        const clue = work.clues.reduce((best, item) => (item.rects.length > 1 && (!best || item.rects.length < best.rects.length) ? item : best), null);
        if (clue) {
            for (const rect of clue.rects) {
                const next = copyOf(work);
                rect.cells.forEach(cell => { next.board[cell] = DOT; });
                rect.border.forEach(cell => { next.board[cell] = WALL; });
                search(next);
                if (grids.length >= limit) return;
            }
            return;
        }
        const around = aroundOf(work.width, work.height);
        let target = -1;
        let most = -1;
        work.board.forEach((v, cell) => {
            if (v !== EMPTY) return;
            const known = around[cell].filter(next => work.board[next] !== EMPTY).length;
            if (known > most) { most = known; target = cell; }
        });
        for (const value of [WALL, DOT]) {
            const next = copyOf(work);
            next.board[target] = value;
            search(next);
            if (grids.length >= limit) return;
        }
    };
    if (validPuzzle(puzzle)) search(startBoard(puzzle));
    return { count: grids.length, grid: grids[0] ?? null, grids };
}

// ---------- 次に決まるマスと、その理由（ヒント） ----------

// 1つの理屈で決まるまだ印のないマスを、弱い理屈から順に探す。なければ null
// { rule, reason（文の種類）, value, cells（決まるマス）, basis（理由のマス）, n（数字の理屈のとき）, dead・chain（trial のとき：行き詰まる理屈と、そこまでに決まるマスの数） }
// 当てる理屈は propagate・trialPass と同じなので、理屈で解ける問題は、これを続けるだけで解ける
export function deduce(puzzle, marks, { trial = true } = {}) {
    const work = startBoard(puzzle, marks);
    const { width, height, board, clues } = work;
    const open = (cells) => cells.filter(cell => board[cell] === EMPTY);

    // number：数字ごとの置き方
    for (const clue of clues) {
        clue.rects = clue.rects.filter(rect => rectFits(rect, board));
        if (!clue.rects.length) return null; // まちがった印がある
        const common = commonCells(clue.rects);
        const white = open(common.white);
        const black = open(common.black);
        const base = { rule: 'number', n: clue.n, basis: [clue.cell] };
        const only = clue.rects.length === 1;
        if (white.length) return { ...base, reason: only ? 'numberOnly' : 'numberAll', value: DOT, cells: white };
        if (black.length) return { ...base, reason: only ? 'numberClosed' : 'numberSide', value: WALL, cells: black, basis: only ? clue.rects[0].cells : [clue.cell] };
    }

    // box：白のかたまりは長方形に閉じる
    const nb = neighborsOf(width, height);
    const groups = groupsOf(puzzle, c => board[c] === DOT);
    for (const group of groups) {
        const cells = open(cellsOfBounds(width, boundsOf(width, group.cells)));
        if (cells.length) return { rule: 'box', reason: 'boxFill', value: DOT, cells, basis: group.cells };
    }
    for (const group of groups) {
        const { r0, c0, r1, c1 } = boundsOf(width, group.cells);
        const sides = [[r0 - 1, c0, r0 - 1, c1], [r1 + 1, c0, r1 + 1, c1], [r0, c0 - 1, r1, c0 - 1], [r0, c1 + 1, r1, c1 + 1]];
        for (const [a, b, c, d] of sides) {
            if (a < 0 || b < 0 || c >= height || d >= width) continue;
            const side = cellsOfBounds(width, { r0: a, c0: b, r1: c, c1: d });
            const walls = side.filter(cell => board[cell] === WALL);
            const cells = open(side);
            if (walls.length && cells.length) return { rule: 'box', reason: 'boxSide', value: WALL, cells, basis: [...group.cells, ...walls] };
        }
    }
    const squares = squaresOf(width, height);
    const threeOf = (whites) => {
        for (const square of squares) {
            const cells = open(square);
            if (cells.length !== 1) continue;
            const known = square.filter(cell => cell !== cells[0]);
            if (known.filter(cell => board[cell] === DOT).length === whites) return { cells, basis: known };
        }
        return null;
    };
    const corner = threeOf(2);
    if (corner) return { rule: 'box', reason: 'boxCorner', value: WALL, ...corner };

    // square：黒を 2×2 にしない
    const square = threeOf(0);
    if (square) return { rule: 'square', reason: 'square', value: DOT, ...square };

    // link：モチは角でひとつながり
    const { need, cut, lost } = linkFacts(work);
    if (lost) return null;
    if (need.length) {
        // 外すと切り離される側のうち、白の少ないほうがいちばん小さいマスを選ぶ（見て分かりやすい順）
        const options = need.map((cell) => {
            const parts = cornerGroups(width, height, c => c !== cell && board[c] !== WALL).map(part => part.filter(c => board[c] === DOT)).filter(part => part.length);
            return { cell, basis: parts.reduce((best, part) => (part.length < best.length ? part : best)) };
        });
        const { cell, basis } = options.reduce((best, item) => (item.basis.length < best.basis.length ? item : best));
        return { rule: 'link', reason: 'linkNeed', value: DOT, cells: [cell], basis };
    }
    if (cut.length) {
        const cells = cornerGroups(width, height, c => cut.includes(c))[0];
        const basis = [...new Set(cells.flatMap(cell => aroundOf(width, height)[cell]))].filter(cell => board[cell] === WALL);
        return { rule: 'link', reason: 'linkCut', value: WALL, cells, basis };
    }
    if (!trial) return null;

    // trial：仮に置いて行き詰まるマスのうち、行き詰まるまでがいちばん短いもの
    const empties = (cells) => cells.reduce((sum, v) => sum + (v === EMPTY ? 1 : 0), 0);
    const before = empties(board);
    let best = null;
    board.forEach((v, cell) => {
        if (v !== EMPTY) return;
        for (const value of [WALL, DOT]) {
            const next = copyOf(work);
            next.board[cell] = value;
            const dead = propagate(next);
            if (!dead) continue;
            const chain = before - empties(next.board);
            if (!best || chain < best.chain) best = { rule: 'trial', reason: 'trial', value: value === WALL ? DOT : WALL, cells: [cell], basis: dead.cells.filter(c => c !== cell), dead: dead.kind, chain };
        }
    });
    return best;
}

// 理屈（ヒント）を続けて解く。{ solved, steps: [deduce の結果…] }
export function solveBySteps(puzzle, options) {
    const marks = new Array(puzzle.numbers.length).fill(EMPTY);
    const steps = [];
    for (;;) {
        const step = deduce(puzzle, marks, options);
        if (!step) break;
        steps.push(step);
        step.cells.forEach(cell => { marks[cell] = step.value; });
    }
    return { solved: marks.every((v, i) => puzzle.numbers[i] || v !== EMPTY), steps };
}

// ---------- 問題を作る ----------

// 組に入れる問題の、仮置きの回数と、1回に読む長さ（行き詰まるまでに決まるマスの数）の上限（長い読みは、人には解きにくいため）
export const POOL_LIMITS = { trials: 3, chain: 8 };
export function isReadable(puzzle) {
    const { solved, steps } = solveBySteps(puzzle);
    const trials = steps.filter(step => step.rule === 'trial');
    return solved && trials.length <= POOL_LIMITS.trials && trials.every(step => step.chain <= POOL_LIMITS.chain);
}

const rectCache = new Map();
function allRects(size, maxArea) {
    const key = `${size}:${maxArea}`;
    if (!rectCache.has(key)) {
        const list = [];
        for (let h = 1; h <= size; h++) for (let w = 1; w <= size && w * h <= maxArea; w++) {
            for (let r = 0; r + h <= size; r++) for (let c = 0; c + w <= size; c++) {
                const rect = makeRect(size, size, r, c, r + h - 1, c + w - 1);
                const corners = [[r - 1, c - 1], [r - 1, c + w], [r + h, c - 1], [r + h, c + w]]
                    .filter(([y, x]) => y >= 0 && x >= 0 && y < size && x < size).map(([y, x]) => y * size + x);
                list.push({ ...rect, corners });
            }
        }
        rectCache.set(key, list);
    }
    return rectCache.get(key);
}

// 答えの配置：長方形のモチを1つ置き、角でつながる所へ、2×2 の黒がなくなるまで足していく（長方形ごとのマスの配列。行き詰まったら null）
export function makeLayout(spec, random) {
    const { size, maxArea } = spec;
    const squares = squaresOf(size, size);
    const white = new Uint8Array(size * size);
    const rects = [];
    let options = allRects(size, maxArea);
    const place = (rect) => {
        rects.push(rect.cells);
        rect.cells.forEach(cell => { white[cell] = 1; });
        options = options.filter(other => other.cells.every(cell => !white[cell]) && other.border.every(cell => !white[cell]));
    };
    place(options[randomInt(random, options.length)]);
    for (;;) {
        const bad = new Uint8Array(size * size);
        let left = 0;
        for (const square of squares) if (square.every(cell => !white[cell])) { left++; square.forEach(cell => { bad[cell] = 1; }); }
        if (!left) return rects;
        const touching = options.filter(rect => rect.corners.some(cell => white[cell]) && rect.cells.some(cell => bad[cell]));
        if (!touching.length) return null;
        place(touching[randomInt(random, touching.length)]);
    }
}

// 問題を1つ作ってみる：配置のモチごとに数字を1つ置き、理屈で解けるなら、解ける限りで数字をいくつか消す（数字のないモチになる）
// 数字のないモチが blanks 個にならないか、必要な理屈の強さが範囲に入らなければ null
export function tryBuild(spec, random, blanks) {
    const { size, minLevel, maxLevel } = spec;
    const rects = makeLayout(spec, random);
    if (!rects) return null;
    const numbers = new Array(size * size).fill(0);
    const places = rects.map((cells) => {
        const cell = cells[randomInt(random, cells.length)];
        numbers[cell] = cells.length;
        return cell;
    });
    const puzzle = { width: size, height: size, numbers };
    if (!logicSolve(puzzle, maxLevel)) return null;
    let rest = blanks;
    while (rest > 0 && places.length > 1) {
        const [cell] = places.splice(randomInt(random, places.length), 1);
        const n = numbers[cell];
        numbers[cell] = 0;
        if (logicSolve(puzzle, maxLevel)) rest--;
        else numbers[cell] = n;
    }
    if (rest > 0) return null;
    return minLevel <= 1 || !logicSolve(puzzle, minLevel - 1) ? puzzle : null;
}

// 数字のないモチの数は先に決める（あとで決めると、作りやすい「なし」に偏るため）
export function buildPuzzle(spec, random) {
    const blanks = spec.minBlank + randomInt(random, spec.maxBlank - spec.minBlank + 1);
    for (;;) {
        const puzzle = tryBuild(spec, random, blanks);
        if (puzzle) return puzzle;
    }
}

// ---------- 文字・向き ----------

const CHARS = '123456789abcdefghijklmnopqrstuvwxyz';
export const encode = (puzzle) => Array.from({ length: puzzle.height }, (_, r) => puzzle.numbers.slice(r * puzzle.width, (r + 1) * puzzle.width).map(n => (n ? CHARS[n - 1] : '.')).join('')).join('/');

export function decode(text) {
    const rows = text.split('/');
    return { width: rows[0].length, height: rows.length, numbers: [...rows.join('')].map(ch => (ch === '.' ? 0 : CHARS.indexOf(ch) + 1)) };
}

// 正方形の盤を回す・裏返す（k は 0〜7。決まりは向きによらないので、解は1つのまま）
export function transform(puzzle, k) {
    const { width: size, numbers } = puzzle;
    const next = new Array(numbers.length).fill(0);
    numbers.forEach((n, i) => {
        let r = Math.floor(i / size);
        let c = i % size;
        if (k & 4) c = size - 1 - c;
        for (let t = 0; t < (k & 3); t++) [r, c] = [c, size - 1 - r];
        next[r * size + c] = n;
    });
    return { width: size, height: size, numbers: next };
}

// 問題（同じ引数なら同じ問題。解は必ず1つ）。組のある難しさは組から1つ選んで向きを変え、ないものはその場で作る
export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const list = spec.pool ? POOL[difficulty] : null;
    if (list?.length) return transform(decode(list[randomInt(random, list.length)]), randomInt(random, 8));
    return buildPuzzle(spec, random);
}
