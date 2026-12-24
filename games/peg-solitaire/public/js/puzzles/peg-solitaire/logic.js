/**
 * ペグソリティアのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 盤：7×7 の格子の一部に穴がある。穴の番号は行ごと（行 * 7 + 列）。
 *   英国式（english）  十字形の 33 穴
 *   フランス式（french） 十字の角を丸めた 37 穴
 *
 * 盤の種類（シードで決まる。variantSeed）
 *   斜め：'english-x'・'french-x'。同じ形の盤で、斜めにも飛べる
 *   形：'tri5'・'tri6'（三角の盤。1辺 5・6 穴。行 r の列は 0〜r で、横・左の列にそって・右の辺にそっての6方向に飛ぶ）・'square'（6×6 の四角）
 *
 * 問題：{ board: 上のどれか, pegs: [穴の番号 …] }（はじめに駒が入っている穴。小さい順。答えは入れない）
 *   盤の種類「印」（goal）だけは goal（穴の番号）が付き、最後の1個をその穴に残さないとクリアにならない
 * 状態：{ moves: [[from, to] …] }（これまでの手。駒の位置は問題に手を順に当てて求める＝状態と盤が食い違わない）
 * 入力：{ from, to }（from の駒が、間の駒を飛び越して to に入る）か、{ back: true }（直前の手を取り消す。ヒントが、行き止まりから戻すのに使う）
 *
 * 手：縦か横に、隣の駒を1つ飛び越して、その向こうの空き穴に入る。飛び越された駒は取り除かれる（斜めは飛べない）
 * 勝ち：駒が1個だけ残る。解は何通りもあるので、答えの一意性は求めない（check は「1個になったか」だけで判定する）
 * ヒントは、今の盤から1個にできる手順を深さ優先で探し、その最初の1手を出す。1個にできない盤（行き止まり）では、戻すよう伝える
 */

import { randomInt, createRandom } from '../../random.js';

export const COLS = 7;
export const BOARD_IDS = ['english', 'french', 'english-x', 'french-x', 'tri5', 'tri6', 'square'];
export const BOARD_NAMES = { english: '英国式', french: 'フランス式', 'english-x': '英国式（斜め）', 'french-x': 'フランス式（斜め）', tri5: '三角15穴', tri6: '三角21穴', square: '四角36穴' };

const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const ALL_DIRS = [...DIRS, [1, 1], [1, -1], [-1, 1], [-1, -1]];
const TRI_DIRS = [...DIRS, [1, 1], [-1, -1]];
// 穴があるか（行 r・列 c）と、飛べる向き
const cross = (r, c) => Math.abs(r - 3) <= 1 || Math.abs(c - 3) <= 1;
const round = (r, c) => Math.abs(r - 3) + Math.abs(c - 3) <= 4;
const SHAPES = {
    english: { test: cross, dirs: DIRS },
    french: { test: round, dirs: DIRS },
    'english-x': { test: cross, dirs: ALL_DIRS },
    'french-x': { test: round, dirs: ALL_DIRS },
    tri5: { test: (r, c) => r < 5 && c <= r, dirs: TRI_DIRS, triangle: true },
    tri6: { test: (r, c) => r < 6 && c <= r, dirs: TRI_DIRS, triangle: true },
    square: { test: (r, c) => r < 6 && c < 6, dirs: DIRS }
};
export const CENTER = 3 * COLS + 3;
const BIT_SPLIT = 30; // 駒の有無を、30 穴ずつの2つの整数にして持つ（探索を速くする）

const compiled = {};
// 盤の情報：cells（穴の番号）・index（穴の番号 → 0 からの通し番号）・moves（飛べる3つ組と、ビット演算の道具）
export function boardInfo(id) {
    if (compiled[id]) return compiled[id];
    const shape = Object.hasOwn(SHAPES, id) ? SHAPES[id] : null;
    if (!shape) throw new Error(`知らない盤です: ${id}`);
    const cells = [];
    for (let r = 0; r < COLS; r++) for (let c = 0; c < COLS; c++) if (shape.test(r, c)) cells.push(r * COLS + c);
    const index = new Map(cells.map((cell, k) => [cell, k]));
    const has = (r, c) => r >= 0 && c >= 0 && r < COLS && c < COLS && index.has(r * COLS + c);
    const part = (k) => (k < BIT_SPLIT ? [1 << k, 0] : [0, 1 << (k - BIT_SPLIT)]);
    const moves = [];
    cells.forEach((cell) => {
        const r = Math.floor(cell / COLS);
        const c = cell % COLS;
        for (const [dr, dc] of shape.dirs) {
            if (!has(r + dr, c + dc) || !has(r + 2 * dr, c + 2 * dc)) continue;
            const over = (r + dr) * COLS + c + dc;
            const to = (r + 2 * dr) * COLS + c + 2 * dc;
            const [fl, fh] = part(index.get(cell));
            const [ol, oh] = part(index.get(over));
            const [tl, th] = part(index.get(to));
            // needL/needH：飛ぶ前に駒が要る穴（from と over）。toL/toH：空いていなければならない穴
            moves.push({ from: cell, over, to, needL: fl | ol, needH: fh | oh, toL: tl, toH: th });
        }
    });
    const overs = new Map(moves.map(m => [m.from * COLS * COLS + m.to, m.over]));
    compiled[id] = {
        id, cells, index, moves, size: cells.length, has: (cell) => index.has(cell),
        triangle: Boolean(shape.triangle),
        overOf: (from, to) => overs.get(from * COLS * COLS + to) ?? -1,
        // 盤のまんなか（手を並べる順に使う）
        middle: [cells.reduce((sum, cell) => sum + Math.floor(cell / COLS), 0) / cells.length, cells.reduce((sum, cell) => sum + cell % COLS, 0) / cells.length]
    };
    return compiled[id];
}

export const isHole = (board, cell) => Number.isInteger(cell) && cell >= 0 && cell < COLS * COLS && boardInfo(board).has(cell);

export function validPuzzle(puzzle) {
    if (!puzzle || !BOARD_IDS.includes(puzzle.board) || !Array.isArray(puzzle.pegs)) return false;
    const info = boardInfo(puzzle.board);
    if (puzzle.goal !== undefined && !(Number.isInteger(puzzle.goal) && info.has(puzzle.goal))) return false;
    return new Set(puzzle.pegs).size === puzzle.pegs.length && puzzle.pegs.every(cell => Number.isInteger(cell) && info.has(cell));
}

// 駒の位置（穴の番号 → 0 か 1 の配列。穴でないところは 0）
export const pegsOf = (puzzle) => {
    const pegs = new Uint8Array(COLS * COLS);
    puzzle.pegs.forEach(cell => { pegs[cell] = 1; });
    return pegs;
};

// 飛ぶ手の、間の穴（縦か横に、ちょうど2つ離れていなければ -1）
export function overOf(from, to) {
    const dr = Math.floor(to / COLS) - Math.floor(from / COLS);
    const dc = (to % COLS) - (from % COLS);
    if (!((Math.abs(dr) === 2 && dc === 0) || (Math.abs(dc) === 2 && dr === 0))) return -1;
    return (from + to) / 2;
}

// 今の駒の位置（pegs）で、from から to に飛べるか
export function canJump(board, pegs, from, to) {
    if (!isHole(board, from) || !isHole(board, to)) return false;
    const over = boardInfo(board).overOf(from, to);
    return over >= 0 && pegs[from] === 1 && pegs[over] === 1 && pegs[to] === 0;
}

// 手を当てる（pegs を書き換える）
function jump(pegs, from, to) {
    pegs[from] = 0;
    pegs[(from + to) / 2] = 0; // どの向きでも、飛び越す穴はまんなか
    pegs[to] = 1;
}

// 問題に手を順に当てた駒の位置。手が反則なら null
export function pegsAfter(puzzle, moves) {
    if (!validPuzzle(puzzle) || !Array.isArray(moves)) return null;
    const pegs = pegsOf(puzzle);
    for (const move of moves) {
        if (!Array.isArray(move) || move.length !== 2 || !canJump(puzzle.board, pegs, move[0], move[1])) return null;
        jump(pegs, move[0], move[1]);
    }
    return pegs;
}

export const countPegs = (pegs) => pegs.reduce((a, b) => a + b, 0);

// 今の駒の位置で飛べる手の一覧 [{ from, over, to }]（穴の番号の小さい順）
export function legalMoves(board, pegs) {
    return boardInfo(board).moves.filter(m => pegs[m.from] === 1 && pegs[m.over] === 1 && pegs[m.to] === 0)
        .map(({ from, over, to }) => ({ from, over, to }));
}

// ある駒の行き先の一覧
export const targetsOf = (board, pegs, from) => legalMoves(board, pegs).filter(m => m.from === from).map(m => m.to);

// ---------- 1個にできるか探す ----------

const toBits = (info, pegs) => {
    let lo = 0;
    let hi = 0;
    info.cells.forEach((cell, k) => {
        if (!pegs[cell]) return;
        if (k < BIT_SPLIT) lo |= 1 << k;
        else hi |= 1 << (k - BIT_SPLIT);
    });
    return [lo, hi];
};

// 探索で調べる盤の数の上限（スマホでも、ヒントが 1 秒以内に返るくらい）。超えたら「分からない」とする
export const NODE_BUDGET = 500000;

// 手を並べる順：駒を盤の中央に寄せる手を先に試す（駒が散らばると行き止まりになりやすい）。距離の2乗で決める
const weight = (cell, [r, c]) => (Math.floor(cell / COLS) - r) ** 2 + (cell % COLS - c) ** 2;
const ORDERED = {};
const orderedMoves = (board, goal) => {
    const key = goal === undefined ? board : `${board}@${goal}`;
    if (!ORDERED[key]) {
        const info = boardInfo(board);
        const { moves } = info;
        // 残す穴が決まっているときは、その穴に寄せる
        const middle = goal === undefined ? info.middle : [Math.floor(goal / COLS), goal % COLS];
        ORDERED[key] = moves
            .map((m, i) => ({ m, i, gain: weight(m.from, middle) + weight(m.over, middle) - weight(m.to, middle) }))
            .sort((a, b) => b.gain - a.gain || a.i - b.i)
            .map(entry => entry.m);
    }
    return ORDERED[key];
};

// 見つけた手順を、途中の局面ごとに覚えておく（ヒントを当て続けても、探すのは最初の1回だけ。CPU が同じ問題を何度も解くときも速い）。
// 途中の局面から探し直しても、先頭から探したときと同じ手順になる（深さ優先の順は同じで、行き止まりの記憶は解に関係しないため）
const SOLVED_CACHE = new Map();
const CACHE_LIMIT = 4000;
const cacheKey = (board, lo, hi, goal) => `${board}${goal === undefined ? '' : `@${goal}`}:${hi * 2 ** BIT_SPLIT + lo}`;

// 今の駒の位置から、1個にする手の列を探す（goal を渡すと、その穴に残る手順だけ）（深さ優先。行き止まりの盤は覚えて、2度は調べない）。
//   { status: 'solved', path: [[from, to] …], nodes }   見つかった（すでに1個なら path は空）
//   { status: 'dead', nodes }                           調べ尽くして、1個にできない
//   { status: 'unknown', nodes }                        調べる数の上限（budget。既定は NODE_BUDGET）に届いた。1個にできるかは分からない
// goal があるときは、まず盤の中央に寄せる順で探し、分からなければ goal に寄せる順でも探す
export function solveFrom(board, pegs, { budget = NODE_BUDGET, goal } = {}) {
    const first = searchFrom(board, pegs, budget, goal, orderedMoves(board));
    if (goal === undefined || first.status !== 'unknown') return first;
    return searchFrom(board, pegs, budget, goal, orderedMoves(board, goal));
}

function searchFrom(board, pegs, budget, goal, moves) {
    const info = boardInfo(board);
    const [startLo, startHi] = toBits(info, pegs);
    const start = countPegs(pegs);
    if (start === 1) return goal === undefined || pegs[goal] ? { status: 'solved', path: [], nodes: 0 } : { status: 'dead', nodes: 0 };
    const k = goal === undefined ? -1 : info.index.get(goal);
    const goalLo = k >= 0 && k < BIT_SPLIT ? 1 << k : 0;
    const goalHi = k >= BIT_SPLIT ? 1 << (k - BIT_SPLIT) : 0;
    const cached = SOLVED_CACHE.get(cacheKey(board, startLo, startHi, goal));
    if (cached) return { status: 'solved', path: cached.map(move => move.slice()), nodes: 0 };
    const dead = new Set();
    const path = [];
    let nodes = 0;
    let exceeded = false;
    const search = (lo, hi, left) => {
        if (left === 1) return goal === undefined || (lo === goalLo && hi === goalHi);
        if (++nodes > budget) { exceeded = true; return false; }
        const key = hi * 2 ** BIT_SPLIT + lo;
        if (dead.has(key)) return false;
        for (const m of moves) {
            if ((lo & m.needL) !== m.needL || (hi & m.needH) !== m.needH || (lo & m.toL) !== 0 || (hi & m.toH) !== 0) continue;
            path.push(m);
            if (search((lo & ~m.needL) | m.toL, (hi & ~m.needH) | m.toH, left - 1)) return true;
            path.pop();
            if (exceeded) return false;
        }
        dead.add(key);
        return false;
    };
    if (!search(startLo, startHi, start)) return { status: exceeded ? 'unknown' : 'dead', nodes };
    const found = path.map(m => [m.from, m.to]);
    // 途中の局面ごとに、残りの手順を覚える
    if (SOLVED_CACHE.size > CACHE_LIMIT) SOLVED_CACHE.clear();
    let lo = startLo;
    let hi = startHi;
    path.forEach((m, i) => {
        SOLVED_CACHE.set(cacheKey(board, lo, hi, goal), found.slice(i));
        lo = (lo & ~m.needL) | m.toL;
        hi = (hi & ~m.needH) | m.toH;
    });
    return { status: 'solved', path: found, nodes };
}

// ---------- 問題を作る ----------

// 難しさごとの盤と駒の数
//   easy   英国式。1個から、逆に飛んで（取った駒を戻して）作った8個。必ず解ける
//   normal 英国式の盤いっぱい（32個）。空き穴は、中央が定番で、ほかの穴も混ぜる（どの穴からも1個にできる）
//   hard   フランス式の盤いっぱい（36個）。1個にできる穴は、盤の対称な8か所だけ。その中で、ヒントが速く解ける3か所（上の2か所と、左の下）を使う
export const PLAN = {
    easy: { board: 'english', reverse: 7 },
    normal: { board: 'english', holes: [24, 24, 24, 24, 24, 16, 22, 26, 32, 2, 4, 44, 46] },
    hard: { board: 'french', holes: [2, 4, 28] }
};

// 盤の種類はシードの置き場で分ける。ふだんの乱数のシード（2^32 未満）はふつうの盤
const VARIANT_BASE = { diagonal: 2 ** 40, shape: 2 ** 41, goal: 2 ** 42 };
export const variantSeed = (variant, seed) => (VARIANT_BASE[variant] ?? 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (Number(seed) >= VARIANT_BASE.goal ? 'goal' : Number(seed) >= VARIANT_BASE.shape ? 'shape' : Number(seed) >= VARIANT_BASE.diagonal ? 'diagonal' : 'standard');

// 空き穴は、1個にできて、ヒントが速く解けると確かめた穴だけ（test/variants.test.js で全部を解く）
export const VARIANT_PLAN = {
    diagonal: {
        easy: { board: 'english-x', reverse: 7 },
        normal: { board: 'english-x', holes: [17, 18, 31] },
        hard: { board: 'french-x', holes: [2, 16, 18, 24, 28, 32] }
    },
    shape: {
        easy: { board: 'tri5', holes: [0, 7, 8, 14, 16, 30] },
        normal: { board: 'tri6', holes: [0, 7, 8, 14, 16, 28, 29, 35] },
        hard: { board: 'square', holes: [1, 2, 4, 7, 15, 28, 32] }
    }
};

// 盤の種類「印」の、ふつう・むずかしい。[はじめの空き穴, 残す穴] の組で、ヒントが速く解けると確かめたものだけ（test/variants.test.js で全部を解く）。
// やさしいは、残す穴の1個から逆に飛んで作る
export const GOAL_PLAN = {
    easy: { board: 'english', reverse: 7 },
    normal: { board: 'english', pairs: [[24, 24], [24, 27], [17, 14], [17, 20], [16, 16], [2, 23], [2, 44], [22, 4], [22, 25], [22, 46], [31, 28], [9, 30], [3, 27], [23, 44]] },
    hard: { board: 'french', pairs: [[2, 22], [4, 2], [28, 14], [28, 38]] }
};

// 逆向きの手：to に駒があり、over と from が空いているとき、to の駒を from に戻し、over にも駒を戻す（飛ぶ手の逆）
function reverseMoves(board, pegs) {
    return boardInfo(board).moves.filter(m => pegs[m.to] === 1 && pegs[m.over] === 0 && pegs[m.from] === 0);
}

function generateReverse(seed, boardId, count, withGoal = false) {
    const info = boardInfo(boardId);
    const random = createRandom(seed);
    for (let attempt = 0; attempt < 200; attempt++) {
        const pegs = new Uint8Array(COLS * COLS);
        const last = info.cells[randomInt(random, info.cells.length)];
        pegs[last] = 1;
        let ok = true;
        for (let step = 0; step < count; step++) {
            const options = reverseMoves(boardId, pegs);
            if (!options.length) { ok = false; break; }
            const m = options[randomInt(random, options.length)];
            pegs[m.to] = 0;
            pegs[m.over] = 1;
            pegs[m.from] = 1;
        }
        if (ok) return { board: boardId, pegs: info.cells.filter(cell => pegs[cell]), ...(withGoal ? { goal: last } : {}) };
    }
    throw new Error('問題を作れませんでした');
}

// 盤いっぱいから、穴を1つ開けた問題
export const fullBoard = (boardId, hole) => ({ board: boardId, pegs: boardInfo(boardId).cells.filter(cell => cell !== hole) });

// 盤いっぱいの問題の、はじめの空き穴（盤いっぱいでなければ -1）
export function holeOf(puzzle) {
    const info = boardInfo(puzzle.board);
    if (puzzle.pegs.length !== info.size - 1) return -1;
    return info.cells.find(cell => !puzzle.pegs.includes(cell));
}

export function generate(seed, difficulty) {
    if (variantOfSeed(seed) === 'goal') {
        const plan = GOAL_PLAN[difficulty] ?? GOAL_PLAN.normal;
        if (plan.reverse) return generateReverse(seed, plan.board, plan.reverse, true);
        const [hole, goal] = plan.pairs[randomInt(createRandom(seed), plan.pairs.length)];
        return { ...fullBoard(plan.board, hole), goal };
    }
    const plans = VARIANT_PLAN[variantOfSeed(seed)] ?? PLAN;
    const plan = plans[difficulty] ?? plans.normal;
    if (plan.reverse) return generateReverse(seed, plan.board, plan.reverse);
    const random = createRandom(seed);
    return fullBoard(plan.board, plan.holes[randomInt(random, plan.holes.length)]);
}
