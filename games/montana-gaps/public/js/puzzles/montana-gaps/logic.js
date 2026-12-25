/**
 * ギャップス（モンタナ）のロジック（DOM に触れない）
 *   札    suit * 13 + rank。suit は 0 ♠・1 ♥・2 ♦・3 ♣、rank は 0 が A
 *   問題  { ranks: 7|13, cells: [札か -1, …] } 段ごとに ranks マスを並べた1本の配列。-1 はすき間（A を抜いた跡）
 *   状態  { moves: '…' } 2文字で1手（元のマスと先のマス）。'--' は配り直し（オンラインで送れる文字だけを使う）
 *   入力  { from, to }（マスの番号）か { redeal: true } か { auto: true }（残りを自動で）か { back: true }
 * すき間には、左どなりと同じマークで1つ大きい札を入れる。段の先頭のすき間には、どの 2 でも入る。
 * いちばん大きい札（K）か、すき間の右には、何も入らない
 */

import { createRandom, shuffle, hashSeed } from '../../random.js';

export const MAX_REDEALS = 2;
export const GAP = -1;
const MAX_MOVES = 1000;   // オンラインで送れる長さ（2000字）に収める
const CODE = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const suitOf = (card) => Math.floor(card / 13);
export const rankOf = (card) => card % 13;
export const rowsOf = (puzzle) => puzzle.cells.length / puzzle.ranks;

export function validPuzzle(puzzle) {
    const { ranks, cells } = puzzle ?? {};
    if (!Number.isInteger(ranks) || ranks < 3 || ranks > 13 || !Array.isArray(cells)) return false;
    if (!cells.length || cells.length % ranks || cells.length > 4 * ranks) return false;
    const cards = cells.filter(c => c !== GAP);
    return cards.length < cells.length && new Set(cards).size === cards.length
        && cards.every(c => Number.isInteger(c) && c >= 0 && c < 52 && rankOf(c) >= 1 && rankOf(c) < ranks);
}

// 番号から配る（A を抜いた跡がすき間）
export function deal(number, ranks) {
    const all = Array.from({ length: ranks * 4 }, (_, i) => Math.floor(i / ranks) * 13 + (i % ranks));
    return { ranks, cells: shuffle(all, createRandom(number)).map(c => (rankOf(c) ? c : GAP)) };
}

export function canMove(ranks, cells, from, to) {
    const card = cells[from];
    if (cells[to] !== GAP || card === undefined || card === GAP) return false;
    if (to % ranks === 0) return rankOf(card) === 1;
    const left = cells[to - 1];
    return left !== GAP && suitOf(left) === suitOf(card) && rankOf(card) === rankOf(left) + 1;
}

// 段の先頭から、そろっている枚数（2 から同じマークで順に）
export function prefixOf(ranks, cells, row) {
    const start = row * ranks;
    const first = cells[start];
    if (first === GAP || rankOf(first) !== 1) return 0;
    let n = 1;
    while (n < ranks - 1 && cells[start + n] === first + n) n++;
    return n;
}

// そろっているマスか（配り直しで動かない）
export const isPlaced = (ranks, cells, at) => at % ranks < prefixOf(ranks, cells, Math.floor(at / ranks));

export function isDone(ranks, cells) {
    for (let row = 0; row * ranks < cells.length; row++) {
        if (prefixOf(ranks, cells, row) !== ranks - 1) return false;
    }
    return true;
}

// 配り直し：そろっていない札を集めて混ぜ、各段のそろった並びのすぐ右を1つ空けて並べる
// 混ぜ方は、そのときの並びと回数で決まる（記録から同じ局面になる）
export function redealCells(ranks, cells, used) {
    const next = cells.slice();
    const loose = [];
    const prefixes = [];
    for (let row = 0; row * ranks < cells.length; row++) {
        const n = prefixOf(ranks, cells, row);
        prefixes.push(n);
        for (let i = n; i < ranks; i++) {
            if (cells[row * ranks + i] !== GAP) loose.push(cells[row * ranks + i]);
        }
    }
    const mixed = shuffle(loose, createRandom(hashSeed(`${used}:${cells.join(',')}`)));
    let at = 0;
    prefixes.forEach((n, row) => {
        for (let i = n; i < ranks; i++) next[row * ranks + i] = i === n ? GAP : mixed[at++] ?? GAP;
    });
    return next;
}

// ---------- 状態 ----------

export function playedState(puzzle, state) {
    if (!validPuzzle(puzzle)) return null;
    const moves = state?.moves;
    if (typeof moves !== 'string' || moves.length % 2 || moves.length > MAX_MOVES * 2) return null;
    const { ranks } = puzzle;
    let cells = puzzle.cells.slice();
    let used = 0;
    for (let i = 0; i < moves.length; i += 2) {
        if (moves[i] === '-') {
            if (moves[i + 1] !== '-' || used >= MAX_REDEALS || isDone(ranks, cells)) return null;
            cells = redealCells(ranks, cells, used++);
            continue;
        }
        const from = CODE.indexOf(moves[i]);
        const to = CODE.indexOf(moves[i + 1]);
        if (from < 0 || to < 0 || !canMove(ranks, cells, from, to)) return null;
        cells[to] = cells[from];
        cells[from] = GAP;
    }
    return { cells, used, count: moves.length / 2 };
}

export const encodeMove = (move) => (move.redeal ? '--' : CODE[move.from] + CODE[move.to]);

// 並びを伸ばす手だけを繰り返して上がれるなら、その手の列。上がれなければ null
export function autoMoves(ranks, cells) {
    const now = cells.slice();
    const moves = [];
    let found = true;
    while (found) {
        found = false;
        for (let row = 0; row * ranks < now.length && !found; row++) {
            const n = prefixOf(ranks, now, row);
            const to = row * ranks + n;
            if (n >= ranks - 1) continue;
            const from = now.findIndex((card, i) => card !== GAP && !isPlaced(ranks, now, i) && canMove(ranks, now, i, to));
            if (from < 0) continue;
            moves.push({ from, to });
            now[to] = now[from];
            now[from] = GAP;
            found = true;
        }
    }
    return moves.length && isDone(ranks, now) ? moves : null;
}

export function applyMove(puzzle, state, input) {
    const now = playedState(puzzle, state);
    if (!now || !input || typeof input !== 'object') return state;
    if (input.back === true) return state.moves ? { moves: state.moves.slice(0, -2) } : state;
    const { ranks } = puzzle;
    let added = '';
    if (input.auto === true) added = (autoMoves(ranks, now.cells) ?? []).map(encodeMove).join('');
    else if (input.redeal === true) {
        if (now.used < MAX_REDEALS && !isDone(ranks, now.cells)) added = '--';
    } else if (Number.isInteger(input.from) && Number.isInteger(input.to) && canMove(ranks, now.cells, input.from, input.to)) {
        added = encodeMove(input);
    }
    if (!added || state.moves.length + added.length > MAX_MOVES * 2) return state;
    return { moves: state.moves + added };
}

// ---------- 解き手 ----------

// 盤の良さ：そろった並びが長いほど良い。続きの並びはおまけ。何も入らないすき間は悪い
function scoreOf(ranks, cells) {
    let placed = 0;
    let score = 0;
    for (let start = 0; start < cells.length; start += ranks) {
        const n = prefixOf(ranks, cells, start / ranks);
        placed += n;
        for (let i = 1; i < ranks; i++) {
            const card = cells[start + i];
            const left = cells[start + i - 1];
            if (card === GAP) {
                if (left === GAP) score -= 3;
                else if (rankOf(left) === ranks - 1) score -= 2;
            } else if (left !== GAP && card === left + 1) score += 2;
        }
    }
    return { placed, score: score + placed * 3 };
}

const keyOf = (cells) => String.fromCharCode(...cells.map(c => c + 66));

// 幅を決めた探索（打ち切りは幅と深さ）。{ solved, node: いちばん良かった局面 }
function beam(ranks, cells, width) {
    const seen = new Set([keyOf(cells)]);
    const first = { cells, parent: null, ...scoreOf(ranks, cells) };
    let best = first;
    let layer = [first];
    let stale = 0;
    if (isDone(ranks, cells)) return { solved: true, node: first };
    for (let depth = 0; depth < 260 && layer.length && stale < 40; depth++) {
        const next = [];
        stale++;
        for (const node of layer) {
            const board = node.cells;
            const where = new Array(52).fill(-1);
            board.forEach((c, i) => { if (c !== GAP) where[c] = i; });
            let startUsed = false;
            for (let to = 0; to < board.length; to++) {
                if (board[to] !== GAP) continue;
                let froms;
                if (to % ranks === 0) {
                    if (startUsed) continue; // 空いた先頭は、どれも同じ
                    startUsed = true;
                    froms = [1, 14, 27, 40].map(c => where[c]).filter(i => i >= 0 && i % ranks !== 0);
                } else {
                    const left = board[to - 1];
                    froms = left !== GAP && rankOf(left) < ranks - 1 && where[left + 1] >= 0 ? [where[left + 1]] : [];
                }
                for (const from of froms) {
                    const moved = board.slice();
                    moved[to] = moved[from];
                    moved[from] = GAP;
                    const key = keyOf(moved);
                    if (seen.has(key)) continue;
                    seen.add(key);
                    const child = { cells: moved, parent: node, move: { from, to }, ...scoreOf(ranks, moved) };
                    if (child.placed === (ranks - 1) * (board.length / ranks)) return { solved: true, node: child };
                    if (child.placed > best.placed) {
                        best = child;
                        stale = 0;
                    }
                    next.push(child);
                }
            }
        }
        layer = next.sort((a, b) => b.score - a.score).slice(0, width);
    }
    return { solved: false, node: best };
}

const pathOf = (node) => {
    const moves = [];
    for (let n = node; n.parent; n = n.parent) moves.push(n.move);
    return moves.reverse();
};

const WIDE = 1000;  // 配り直さずに上がる道を探す幅
const NARROW = 100; // 配り直しを入れて探すときの幅

function redealPlan(ranks, cells, used) {
    const { solved, node } = beam(ranks, cells, NARROW);
    if (solved) return pathOf(node);
    if (used >= MAX_REDEALS) return null;
    const rest = redealPlan(ranks, redealCells(ranks, node.cells, used), used + 1);
    return rest && [...pathOf(node), { redeal: true }, ...rest];
}

// 配り直さずに上がれる手の列。見つからなければ null
export function directPlan(ranks, cells) {
    const { solved, node } = beam(ranks, cells, WIDE);
    return solved ? pathOf(node) : null;
}

/**
 * 解く手順を探す。まず配り直さない道を探し、なければ、いちばんそろった局面で配り直して続ける
 * 上がれれば手の列（{ from, to } か { redeal: true }）、見つからなければ null
 */
export const findPlan = (ranks, cells, used) => directPlan(ranks, cells) ?? redealPlan(ranks, cells, used);

// 手順は局面ごとに覚える（ヒントを当て続けても、探すのは最初の1回だけ）
const cache = new Map();
const stateKey = (ranks, cells, used) => `${ranks}|${used}|${keyOf(cells)}`;

export function nextMove(ranks, cells, used) {
    const key = stateKey(ranks, cells, used);
    if (cache.has(key)) return cache.get(key);
    if (cache.size > 5000) cache.clear();
    const plan = findPlan(ranks, cells, used);
    if (!plan?.length) {
        cache.set(key, null);
        return null;
    }
    let board = cells.slice();
    let count = used;
    for (const move of plan) {
        cache.set(stateKey(ranks, board, count), move);
        if (move.redeal) board = redealCells(ranks, board, count++);
        else {
            board = board.slice();
            board[move.to] = board[move.from];
            board[move.from] = GAP;
        }
    }
    return plan[0];
}
