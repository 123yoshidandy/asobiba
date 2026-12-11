/**
 * もちころのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ width, height, numbers: [0|1.. …] }（数字のマス。0 は数字なし。左上から行ごと）
 * 状態：{ cells: [0|1|2 …] }（0 未定・1 壁（塗ったマス）・2 島の印（塗らないとわかったマス）。数字のマスは 0 のまま）
 * 入力：{ cells: [マスの番号…], value: 0|1|2 }（押した・なぞったマスをまとめて同じ値にする。数字のマスは受け付けない）
 *
 * 決まり：塗らないマス（白）は、たて・よこにつながったかたまり（島）に分かれる。島はすべて長方形（正方形を含む）で、
 * 数字を1つだけ含み、数字はその島のマスの数に等しい。塗ったマス（壁）はすべてたて・よこにつながり、2×2 にかたまらない。
 *
 * 解き方の考え方：島は長方形なので、数字ごとに「その数字を含む長方形の置き方」（候補）の一覧が決まる。
 * 答えは、数字ごとに候補を1つずつ選び、島どうしがぶつかったり（重なる・辺で接する）せず、残りの壁がつながって 2×2 にならない組。
 * 理屈は、候補を減らす決まりの積み重ね（shape → near → square → link。さらに仮に置いて矛盾を探す trial）
 */

import { createRandom, randomInt } from '../../random.js';
import { POOL } from './pool.js';

export const EMPTY = 0;
export const WALL = 1;
export const DOT = 2;

// 難しさごとの大きさ・島の大きさの上限（maxArea）・必要な理屈の強さの範囲（neededLevel の minLevel〜maxLevel）。
// 理屈の強さ：1 shape・near（置き方を、数字ひとつずつと、となりあう島とのぶつかりで絞る）／2 square（2×2 の壁にならない）／3 link（壁がつながる）／4 trial（仮に置いて矛盾を探す）
// pool：前もって作って確かめた組（pool.js）から選ぶ（その場で作ると 200ms を超えることがあるため。scripts/build-pool.mjs）
export const SPECS = {
    easy: { size: 5, maxArea: 6, minLevel: 0, maxLevel: 2 },
    normal: { size: 7, maxArea: 9, minLevel: 2, maxLevel: 3 },
    hard: { size: 9, maxArea: 12, minLevel: 3, maxLevel: 4, pool: true }
};

// 解き方の盤の値：0 白・1 黒（isSolution と答えの盤）
const WHITE_CELL = 0;
const BLACK_CELL = 1;

export const RULES = ['shape', 'near', 'square', 'link'];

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

// 長方形か（かたまりの外接する長方形の面積と、マスの数が同じ）
export function isRectangle(width, cells) {
    let r0 = Infinity; let r1 = -1; let c0 = Infinity; let c1 = -1;
    for (const cell of cells) {
        const r = Math.floor(cell / width);
        const c = cell % width;
        if (r < r0) r0 = r;
        if (r > r1) r1 = r;
        if (c < c0) c0 = c;
        if (c > c1) c1 = c;
    }
    return (r1 - r0 + 1) * (c1 - c0 + 1) === cells.length;
}

// 外接する長方形の面積
export function boundingArea(width, cells) {
    let r0 = Infinity; let r1 = -1; let c0 = Infinity; let c1 = -1;
    for (const cell of cells) {
        const r = Math.floor(cell / width);
        const c = cell % width;
        if (r < r0) r0 = r;
        if (r > r1) r1 = r;
        if (c < c0) c0 = c;
        if (c > c1) c1 = c;
    }
    return (r1 - r0 + 1) * (c1 - c0 + 1);
}

// 答えの盤（0 白・1 黒）が決まりをすべて満たすか
export function isSolution(puzzle, grid) {
    if (!validPuzzle(puzzle) || !Array.isArray(grid) || grid.length !== puzzle.numbers.length) return false;
    const { width, height, numbers } = puzzle;
    if (numbers.some((n, i) => n && grid[i] !== WHITE_CELL)) return false;
    for (const square of squaresOf(width, height)) if (square.every(c => grid[c] === BLACK_CELL)) return false;
    for (const group of groupsOf(puzzle, c => grid[c] === WHITE_CELL)) {
        if (group.numbers.length !== 1 || numbers[group.numbers[0]] !== group.cells.length || !isRectangle(width, group.cells)) return false;
    }
    return groupsOf(puzzle, c => grid[c] === BLACK_CELL).length <= 1;
}

// ---------- 長方形の候補 ----------

export const cluesOf = (puzzle) => {
    const list = [];
    puzzle.numbers.forEach((n, cell) => { if (n) list.push({ cell, n }); });
    return list;
};

// 2つの長方形が置けないか（重なる・辺で接する。角だけで接するのは置ける）
export function conflicts(a, b) {
    const gapR = Math.max(a.r0, b.r0) - Math.min(a.r1, b.r1) - 1;
    const gapC = Math.max(a.c0, b.c0) - Math.min(a.c1, b.c1) - 1;
    return gapR <= 0 && gapC <= 0 && !(gapR === 0 && gapC === 0);
}

function makeRect(width, r0, c0, r1, c1) {
    const cells = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * width + c);
    return { r0, c0, r1, c1, cells };
}

// 数字ごとの候補（数字のマスを含み、ほかの数字を含まず、ほかの数字のマスと辺で接しない長方形）
export function candidatesOf(puzzle) {
    const { width, height, numbers } = puzzle;
    const clues = cluesOf(puzzle);
    return clues.map(({ cell, n }, index) => {
        const row = Math.floor(cell / width);
        const col = cell % width;
        const list = [];
        for (let h = 1; h <= n; h++) {
            if (n % h) continue;
            const w = n / h;
            if (w > width || h > height) continue;
            for (let r0 = Math.max(0, row - h + 1); r0 <= Math.min(row, height - h); r0++) {
                for (let c0 = Math.max(0, col - w + 1); c0 <= Math.min(col, width - w); c0++) {
                    const r1 = r0 + h - 1;
                    const c1 = c0 + w - 1;
                    let ok = true;
                    for (let r = r0 - 1; r <= r1 + 1 && ok; r++) {
                        for (let c = c0 - 1; c <= c1 + 1 && ok; c++) {
                            if (r < 0 || c < 0 || r >= height || c >= width || (r === row && c === col)) continue;
                            const corner = (r < r0 || r > r1) && (c < c0 || c > c1);
                            if (!corner && numbers[r * width + c]) ok = false;
                        }
                    }
                    if (ok) list.push({ ...makeRect(width, r0, c0, r1, c1), clue: index });
                }
            }
        }
        return list;
    });
}

// ---------- 数え上げ（解の数） ----------

// 解を limit 個まで探す。{ count, grid（1つ目の解）, grids（見つけた解すべて）}
export function countSolutions(puzzle, limit = 2) {
    const result = { count: 0, grid: null, grids: [] };
    if (!validPuzzle(puzzle)) return result;
    const { width, height, numbers } = puzzle;
    const total = numbers.length;
    const squares = squaresOf(width, height);
    const clueCount = numbers.reduce((s, n) => s + (n ? 1 : 0), 0);
    if (!clueCount) {
        // 数字がなければ、全部が黒（2×2 があれば解なし）
        const grid = new Array(total).fill(BLACK_CELL);
        if (isSolution(puzzle, grid)) { result.count = 1; result.grid = grid; result.grids.push(grid); }
        return result;
    }
    const start = candidatesOf(puzzle);
    if (start.some(list => !list.length)) return result;
    const chosen = new Array(clueCount).fill(null);

    const covered = new Uint16Array(total);
    const blocked = (domains) => {
        covered.fill(0);
        for (const list of domains) for (const rect of list) for (const cell of rect.cells) covered[cell]++;
        return squares.some(sq => !covered[sq[0]] && !covered[sq[1]] && !covered[sq[2]] && !covered[sq[3]]);
    };

    const finish = () => {
        const grid = new Array(total).fill(BLACK_CELL);
        for (const rect of chosen) for (const cell of rect.cells) grid[cell] = WHITE_CELL;
        if (!isSolution(puzzle, grid)) return;
        result.count++;
        result.grids.push(grid);
        if (!result.grid) result.grid = grid;
    };

    const dfs = (domains, assigned) => {
        if (result.count >= limit) return;
        if (blocked(domains)) return;
        let pick = -1;
        for (let i = 0; i < domains.length; i++) {
            if (assigned[i]) continue;
            if (pick < 0 || domains[i].length < domains[pick].length) pick = i;
        }
        if (pick < 0) { finish(); return; }
        for (const rect of domains[pick]) {
            const next = domains.map((list, i) => (i === pick ? [rect] : assigned[i] ? list : list.filter(other => !conflicts(rect, other))));
            if (next.some(list => !list.length)) continue;
            const nextAssigned = assigned.slice();
            nextAssigned[pick] = true;
            chosen[pick] = rect;
            dfs(next, nextAssigned);
            if (result.count >= limit) return;
        }
    };
    dfs(start, new Array(clueCount).fill(false));
    return result;
}

// ---------- 理屈（候補を減らす決まり） ----------

// 候補の一覧（数字ごと）の組。marks（状態の cells）があれば、印と合わない候補を先に除く
export function startDomains(puzzle, marks = null) {
    let domains = candidatesOf(puzzle);
    if (marks) {
        const { width, height } = puzzle;
        const nb = neighborsOf(width, height);
        domains = domains.map(list => list.filter(rect => {
            const inside = new Set(rect.cells);
            for (const cell of rect.cells) {
                if (marks[cell] === WALL) return false;
                // 外の「島の印」のマスは、この島と辺で接してはいけない（接すると同じ島になる）
                for (const next of nb[cell]) if (!inside.has(next) && marks[next] === DOT) return false;
            }
            return true;
        }));
    }
    return domains;
}

// 決まるマス：{ white（どの置き方でも島のマス）, black（どの数字の島にも入れないマス） }
export function factsOf(puzzle, domains) {
    const total = puzzle.numbers.length;
    const count = new Uint16Array(total);
    const white = new Uint8Array(total);
    for (const list of domains) {
        if (!list.length) continue;
        const inAll = new Uint16Array(total);
        for (const rect of list) for (const cell of rect.cells) { count[cell]++; inAll[cell]++; }
        for (let cell = 0; cell < total; cell++) if (inAll[cell] === list.length) white[cell] = 1;
    }
    const black = [];
    const whites = [];
    for (let cell = 0; cell < total; cell++) {
        if (white[cell]) whites.push(cell);
        else if (!count[cell]) black.push(cell);
    }
    return { white: whites, black };
}

// 決まりを、変わらなくなるまで当てる。矛盾したら false。domains は書き換える
// level 1：となりあう島とぶつからない置き方だけを残す（near）／2：2×2 の壁にならない置き方だけを残す（square）／3：壁がつながる置き方だけを残す（link）
export function propagate(puzzle, domains, level = 3) {
    const { width, height } = puzzle;
    const squares = squaresOf(width, height);
    const total = puzzle.numbers.length;
    const nb = neighborsOf(width, height);
    let changed = true;
    while (changed) {
        changed = false;
        if (domains.some(list => !list.length)) return false;
        if (level >= 1) {
            for (let i = 0; i < domains.length; i++) {
                const kept = domains[i].filter(rect => domains.every((other, j) => j === i || other.some(o => !conflicts(rect, o))));
                if (kept.length !== domains[i].length) { domains[i] = kept; changed = true; }
                if (!kept.length) return false;
            }
        }
        if (level >= 2) {
            for (const sq of squares) {
                const owners = [];
                domains.forEach((list, i) => { if (list.some(rect => sq.some(c => rect.cells.includes(c)))) owners.push(i); });
                if (!owners.length) return false;
                if (owners.length === 1) {
                    const i = owners[0];
                    const kept = domains[i].filter(rect => sq.some(c => rect.cells.includes(c)));
                    if (kept.length !== domains[i].length) { domains[i] = kept; changed = true; }
                }
            }
        }
        if (level >= 3) {
            const facts = factsOf(puzzle, domains);
            const sure = new Uint8Array(total);
            facts.white.forEach(c => { sure[c] = 1; });
            for (let i = 0; i < domains.length; i++) {
                if (domains[i].length < 2) continue;
                const kept = domains[i].filter(rect => {
                    // この置き方にすると、どの数字の島にも入れないマスが、白と決まったマスにじゃまされず1つにつながるか
                    const blocked = sure.slice();
                    rect.cells.forEach(c => { blocked[c] = 1; });
                    const need = facts.black;
                    if (need.length < 2) return true;
                    const seen = new Uint8Array(total);
                    const stack = [need[0]];
                    seen[need[0]] = 1;
                    let reached = 1;
                    while (stack.length) {
                        const cell = stack.pop();
                        for (const next of nb[cell]) {
                            if (seen[next] || blocked[next]) continue;
                            seen[next] = 1;
                            if (facts.black.includes(next)) reached++;
                            stack.push(next);
                        }
                    }
                    return reached === need.length;
                });
                if (kept.length !== domains[i].length) { domains[i] = kept; changed = true; }
                if (!kept.length) return false;
            }
        }
    }
    if (domains.every(list => list.length === 1)) return isSolution(puzzle, gridOfDomains(puzzle, domains));
    return true;
}

export function gridOfDomains(puzzle, domains) {
    const grid = new Array(puzzle.numbers.length).fill(BLACK_CELL);
    for (const list of domains) if (list.length === 1) for (const cell of list[0].cells) grid[cell] = WHITE_CELL;
    return grid;
}

const copyDomains = (domains) => domains.map(list => list.slice());

// 仮に1つの置き方にして、決まりで矛盾したら、その置き方を除く。除いた数を返す（矛盾した置き方の数）
export function trialPass(puzzle, domains) {
    let removed = 0;
    for (let i = 0; i < domains.length; i++) {
        if (domains[i].length < 2) continue;
        const kept = domains[i].filter(rect => {
            const trial = copyDomains(domains);
            trial[i] = [rect];
            return propagate(puzzle, trial, 3);
        });
        if (kept.length !== domains[i].length) {
            removed += domains[i].length - kept.length;
            domains[i] = kept;
            if (!propagate(puzzle, domains, 3)) return removed;
        }
    }
    return removed;
}

// 理屈だけで解く。{ solved, grid, trials（仮置きで置き方を除いた回数）, level }
export function logicSolve(puzzle, { level = 3, trial = false, marks = null } = {}) {
    const domains = startDomains(puzzle, marks);
    let trials = 0;
    let usedLevel = 0;
    for (;;) {
        if (!propagate(puzzle, domains, level)) return { solved: false, grid: null, trials, level: usedLevel };
        if (domains.every(list => list.length === 1)) return { solved: true, grid: gridOfDomains(puzzle, domains), trials, level: usedLevel };
        if (!trial) {
            return { solved: false, grid: null, trials, level: usedLevel };
        }
        const removed = trialPass(puzzle, domains);
        if (!removed) return { solved: false, grid: null, trials, level: usedLevel };
        trials += removed;
    }
}

// 必要な理屈の強さ（0 は shape だけ・1 near・2 square・3 link・4 仮置き。解けなければ -1）
export function neededLevel(puzzle) {
    for (const level of [0, 1, 2, 3]) {
        if (logicSolve(puzzle, { level }).solved) return level;
    }
    return logicSolve(puzzle, { level: 3, trial: true }).solved ? 4 : -1;
}

// 次に決まるマス。marks（状態の cells）と今の決まりから、まだ印のないマスを理屈の弱い順に探す。{ rule, value, cells }（なければ null）
export function deduce(puzzle, marks, { trial = true } = {}) {
    const newFacts = (facts) => {
        const white = facts.white.filter(c => !puzzle.numbers[c] && marks[c] !== DOT);
        const black = facts.black.filter(c => marks[c] !== WALL);
        return { white, black };
    };
    for (let level = 0; level <= 3; level++) {
        const domains = startDomains(puzzle, marks);
        if (!propagate(puzzle, domains, level)) continue;
        const { white, black } = newFacts(factsOf(puzzle, domains));
        if (black.length) return { rule: RULES[level], value: WALL, cells: black };
        if (white.length) return { rule: RULES[level], value: DOT, cells: white };
    }
    if (!trial) return null;
    const domains = startDomains(puzzle, marks);
    if (!propagate(puzzle, domains, 3)) return null;
    while (trialPass(puzzle, domains)) {
        if (!propagate(puzzle, domains, 3)) break;
        const { white, black } = newFacts(factsOf(puzzle, domains));
        if (black.length) return { rule: 'trial', value: WALL, cells: black };
        if (white.length) return { rule: 'trial', value: DOT, cells: white };
    }
    return null;
}

// ---------- 問題を作る ----------

// 候補の置き方（幅・高さ）を、小さめに偏らせて選ぶ
function randomRectSize(spec, random) {
    for (;;) {
        const w = 1 + Math.floor(Math.pow(random(), 1.4) * Math.min(spec.size, spec.maxArea));
        const h = 1 + Math.floor(Math.pow(random(), 1.4) * Math.min(spec.size, spec.maxArea));
        if (w * h <= spec.maxArea && w <= spec.size && h <= spec.size) return [w, h];
    }
}

// 答えの配置：長方形の島を、ぶつからないよう置き、壁がつながり 2×2 にならないようにする（なければ null）
export function makeLayout(spec, random) {
    const size = spec.size;
    for (let attempt = 0; attempt < 200; attempt++) {
        const rects = [];
        const fits = (rect) => rects.every(other => !conflicts(rect, other));
        for (let k = 0; k < size * size * 3; k++) {
            const [w, h] = randomRectSize(spec, random);
            const r0 = randomInt(random, size - h + 1);
            const c0 = randomInt(random, size - w + 1);
            const rect = makeRect(size, r0, c0, r0 + h - 1, c0 + w - 1);
            if (fits(rect)) rects.push(rect);
        }
        const white = new Uint8Array(size * size);
        rects.forEach(rect => rect.cells.forEach(c => { white[c] = 1; }));
        // 2×2 の黒を、島を足して崩す
        let ok = true;
        const squares = squaresOf(size, size);
        for (let guard = 0; guard < 60 && ok; guard++) {
            const bad = squares.filter(sq => sq.every(c => !white[c]));
            if (!bad.length) break;
            const sq = bad[randomInt(random, bad.length)];
            const options = [];
            for (let w = 1; w <= 3; w++) for (let h = 1; h <= 3; h++) {
                if (w * h > spec.maxArea) continue;
                for (let r0 = 0; r0 + h <= size; r0++) for (let c0 = 0; c0 + w <= size; c0++) {
                    const rect = makeRect(size, r0, c0, r0 + h - 1, c0 + w - 1);
                    if (rect.cells.some(c => sq.includes(c)) && fits(rect)) options.push(rect);
                }
            }
            if (!options.length) { ok = false; break; }
            const rect = options[randomInt(random, options.length)];
            rects.push(rect);
            rect.cells.forEach(c => { white[c] = 1; });
        }
        if (!ok || squares.some(sq => sq.every(c => !white[c]))) continue;
        const pseudo = { width: size, height: size, numbers: new Array(size * size).fill(0) };
        const blackGroups = groupsOf(pseudo, c => !white[c]);
        if (blackGroups.length !== 1 || rects.length < spec.minRegions) continue;
        return rects;
    }
    return null;
}

// 問題を作る：配置の島ごとに数字を1つ置き、解が1つになるまで、数字の位置を動かす（答えと別の解を消す）
export function buildPuzzle(spec, random, tries = Infinity) {
    for (let attempt = 0; attempt < tries; attempt++) {
        const rects = makeLayout({ minRegions: 0, ...spec }, random);
        if (!rects) continue;
        const size = spec.size;
        const place = rects.map(rect => rect.cells[randomInt(random, rect.cells.length)]);
        const answer = new Array(size * size).fill(BLACK_CELL);
        rects.forEach(rect => rect.cells.forEach(c => { answer[c] = WHITE_CELL; }));
        for (let round = 0; round < 40; round++) {
            const numbers = new Array(size * size).fill(0);
            place.forEach((cell, i) => { numbers[cell] = rects[i].cells.length; });
            const puzzle = { width: size, height: size, numbers };
            const found = countSolutions(puzzle, 2);
            if (found.count === 1) return puzzle;
            if (found.count === 0) break;
            // 答えと違う解にある、数字の位置を動かす（答えの長方形の中で、別の解の島に入らないマスへ）
            const other = found.grids.find(g => g.some((v, i) => v !== answer[i])) ?? found.grids[0];
            const moves = [];
            rects.forEach((rect, i) => {
                const spare = rect.cells.filter(c => other[c] === BLACK_CELL);
                if (spare.length) moves.push([i, spare]);
            });
            if (moves.length) {
                const [i, spare] = moves[randomInt(random, moves.length)];
                place[i] = spare[randomInt(random, spare.length)];
            } else {
                const i = randomInt(random, rects.length);
                place[i] = rects[i].cells[randomInt(random, rects[i].cells.length)];
            }
        }
    }
    return null;
}

// 必要な理屈の強さが難しさに合う問題を作る（buildPuzzle で作り、neededLevel が範囲に入るものだけを使う）
export function buildGraded(spec, random) {
    for (;;) {
        const puzzle = buildPuzzle(spec, random);
        if (!puzzle) continue;
        const level = neededLevel(puzzle);
        if (level >= spec.minLevel && level <= spec.maxLevel) return puzzle;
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
    return buildGraded(spec, random);
}
