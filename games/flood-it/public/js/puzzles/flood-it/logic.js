/**
 * フラッドイットのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 盤：N×N のマスに、色（0〜colors-1）が並ぶ。左上のマスから、同じ色でつながった領域が「いまの領域」
 * 問題：{ size, colors, cells, par, limit }
 *   cells  マスの色（左上から右へ、上から下へ。size*size 個）
 *   par    目標の手数（貪欲法に1手先の探索を足した手順の手数。★3 の目安）
 *   limit  手数の上限（par に、難しさごとの余裕を足したもの）。この手数以内に盤全体を1色にすればクリア
 * 状態：{ moves: [色 …] }（これまでに塗った色。盤は、問題に手を順に当てて求める＝状態と盤が食い違わない）
 * 入力：{ color }（領域を、その色に塗り替える）、{ undo: true }（1手戻す。ヒントが「待った」を勧めるのに使う）
 *
 * 手：領域を、隣り合う別の色に塗り替える。隣り合う同じ色のマスが領域に飲み込まれて広がる。何も飲み込まない手（領域の色・隣にない色）は打てない
 * 勝ち：limit 手以内に、盤全体が領域になる（手数がなくなったら、それ以上塗れない）
 *
 * 目標の手数とヒント：最少の手数は計算が重いので、次の手を「その手のあと、貪欲に（飲み込むマスが最多の色を）塗り続けたときの手数が最小の手」にして
 * 求める（同点は、飲み込むマスが多い方・色の小さい方）。この選び方は盤だけで決まる（それまでの手によらない）ので、
 * 今の盤からの手順 = 今の盤からの次の手を繰り返したもの。ヒントは、その次の手。手数が足りなくなった盤からは、「待った」を勧める
 */

import { createRandom, randomInt } from '../../random.js';

export const MAX_SIZE = 14;
export const MAX_COLORS = 6;

// 難しさごとの、盤の大きさ・色の数・手数の余裕（limit = par + slack）
export const PLAN = {
    easy: { size: 8, colors: 4, slack: 6 },
    normal: { size: 12, colors: 5, slack: 5 },
    hard: { size: 14, colors: 6, slack: 5 }
};

export const COLOR_NAMES = ['赤', '黄', '緑', '青', '紫', '桃'];
export const colorName = (color) => COLOR_NAMES[color] ?? String(color + 1);

export const validPuzzle = (puzzle) => Boolean(puzzle)
    && Number.isInteger(puzzle.size) && puzzle.size >= 2 && puzzle.size <= MAX_SIZE
    && Number.isInteger(puzzle.colors) && puzzle.colors >= 2 && puzzle.colors <= MAX_COLORS
    && Array.isArray(puzzle.cells) && puzzle.cells.length === puzzle.size * puzzle.size
    && puzzle.cells.every(c => Number.isInteger(c) && c >= 0 && c < puzzle.colors)
    && Number.isInteger(puzzle.par) && puzzle.par >= 0
    && Number.isInteger(puzzle.limit) && puzzle.limit >= puzzle.par;

// ---------- 盤の計算 ----------

const NEIGHBORS = new Map();
function neighborLists(size) {
    if (!NEIGHBORS.has(size)) {
        const lists = [];
        for (let i = 0; i < size * size; i++) {
            const x = i % size;
            const y = (i - x) / size;
            const list = [];
            if (y > 0) list.push(i - size);
            if (x > 0) list.push(i - 1);
            if (x < size - 1) list.push(i + 1);
            if (y < size - 1) list.push(i + size);
            lists.push(list);
        }
        NEIGHBORS.set(size, lists);
    }
    return NEIGHBORS.get(size);
}

let stamp = 0;
const mark = new Int32Array(MAX_SIZE * MAX_SIZE);

// 領域に、色 c で隣り合うマス（とそれにつながる c 色のマス）を飲み込む。apply が偽なら、飲み込む数だけ数える
function absorb(size, cells, region, color, apply) {
    const lists = neighborLists(size);
    const n = size * size;
    stamp++;
    const stack = [];
    for (let i = 0; i < n; i++) {
        if (!region[i]) continue;
        for (const j of lists[i]) {
            if (!region[j] && cells[j] === color && mark[j] !== stamp) { mark[j] = stamp; stack.push(j); }
        }
    }
    let count = 0;
    while (stack.length) {
        const i = stack.pop();
        count++;
        if (apply) region[i] = 1;
        for (const j of lists[i]) {
            if (!region[j] && cells[j] === color && mark[j] !== stamp) { mark[j] = stamp; stack.push(j); }
        }
    }
    return count;
}

// 盤の状態：領域（0/1 の印）・領域の色・領域のマス数
export function startBoard(puzzle) {
    const board = { size: puzzle.size, cells: puzzle.cells, region: new Uint8Array(puzzle.cells.length), color: puzzle.cells[0], count: 1 };
    board.region[0] = 1;
    board.count += absorb(board.size, board.cells, board.region, board.color, true);
    return board;
}

const cloneBoard = (board) => ({ ...board, region: board.region.slice() });

// 色 color に塗る（board を書き換える）。飲み込んだマス数を返す
function paint(board, color) {
    const gained = absorb(board.size, board.cells, board.region, color, true);
    board.color = color;
    board.count += gained;
    return gained;
}

export const isComplete = (board) => board.count === board.size * board.size;

// 塗れる色（領域の隣にあって、領域と別の色）と、塗ったときに飲み込むマス数
export function options(board, colors) {
    const result = [];
    for (let color = 0; color < colors; color++) {
        if (color === board.color) continue;
        const gain = absorb(board.size, board.cells, board.region, color, false);
        if (gain > 0) result.push({ color, gain });
    }
    return result;
}

// 手を順に当てた盤（手が打てない・色がおかしければ null）
export function boardAfter(puzzle, moves) {
    if (!validPuzzle(puzzle) || !Array.isArray(moves)) return null;
    const board = startBoard(puzzle);
    for (const color of moves) {
        if (!Number.isInteger(color) || color < 0 || color >= puzzle.colors) return null;
        if (color !== board.color) paint(board, color);
    }
    return board;
}

// この盤から、貪欲に（飲み込むマスが最多の色を）塗り続けたときの手数
function greedySteps(board, colors) {
    const work = cloneBoard(board);
    let steps = 0;
    while (!isComplete(work)) {
        let best = -1;
        let bestGain = 0;
        for (let color = 0; color < colors; color++) {
            if (color === work.color) continue;
            const gain = absorb(work.size, work.cells, work.region, color, false);
            if (gain > bestGain) { bestGain = gain; best = color; }
        }
        if (best < 0) break;
        paint(work, best);
        steps++;
    }
    return steps;
}

// 次の手：その手のあとの貪欲の手数が最小の色（同点は、飲み込むマスが多い方・色の小さい方）。完了していれば null
export function nextColor(board, colors) {
    if (isComplete(board)) return null;
    let best = null;
    for (const { color, gain } of options(board, colors)) {
        const after = cloneBoard(board);
        paint(after, color);
        const score = 1 + greedySteps(after, colors);
        if (!best || score < best.score || (score === best.score && gain > best.gain)) best = { color, gain, score };
    }
    return best ? best.color : null;
}

// この盤からの手順（色の並び）
export function planFrom(board, colors) {
    const work = cloneBoard(board);
    const moves = [];
    while (!isComplete(work)) {
        const color = nextColor(work, colors);
        if (color === null) break;
        paint(work, color);
        moves.push(color);
    }
    return moves;
}

// 盤から目標までの手数（ヒントのたびに求め直さないよう、覚えておく。盤は、元の並びと手の列で決まる）
const REMAINING = new Map();
export function movesLeft(puzzle, moves) {
    const base = puzzle.cells.join('');
    const key = `${puzzle.size}:${base}|${moves.join('')}`;
    const known = REMAINING.get(key);
    if (known !== undefined) return known;
    const board = boardAfter(puzzle, moves);
    if (!board) return 0;
    const plan = planFrom(board, puzzle.colors);
    // 手順をたどった先の盤の残りも、同じ手順の残りになる（次の手が盤だけで決まるため）
    if (REMAINING.size > 4000) REMAINING.clear();
    const walked = [...moves];
    plan.forEach((color, i) => {
        REMAINING.set(`${puzzle.size}:${base}|${walked.join('')}`, plan.length - i);
        walked.push(color);
    });
    REMAINING.set(`${puzzle.size}:${base}|${walked.join('')}`, 0);
    return plan.length;
}

// ---------- 問題 ----------

export function generate(seed, difficulty) {
    const { size, colors, slack } = PLAN[difficulty] ?? PLAN.normal;
    const random = createRandom(Number.isFinite(seed) ? Math.trunc(seed) : 0);
    const cells = Array.from({ length: size * size }, () => randomInt(random, colors));
    const board = startBoard({ size, cells });
    const par = planFrom(board, colors).length;
    return { size, colors, cells, par, limit: par + slack };
}

// 余った手数（limit − 使った手数）に応じた ★。par 以内（余り ≥ slack）で ★3、余りが slack の半分以上で ★2、それ以外は ★1
export function starsFor(puzzle, moves) {
    const slack = puzzle.limit - puzzle.par;
    const left = puzzle.limit - moves;
    if (left >= slack) return 3;
    if (left >= Math.ceil(slack / 2)) return 2;
    return 1;
}

// 数字キー（1〜）で塗る色
export const colorForKey = (key, colors) => {
    const n = Number(key);
    return Number.isInteger(n) && n >= 1 && n <= colors ? n - 1 : -1;
};
