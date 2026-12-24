/**
 * ユーコンのロジック（DOM に触れない）
 *   札    0〜51 の数。suit = floor(札 / 13)（0 ♠・1 ♥・2 ♦・3 ♣）、rank = 札 % 13（0 が A）
 *   問題  { ranks: 8|13, columns: [[札, …]（下から上へ）], down: [列ごとの伏せ札の数] }
 *   状態  { moves: '…' } 移した手。3文字で1手（元の列・元の列の何枚目か（36進）・先の列の番号か 'f'（組札））
 *   入力  { from, index, to } か { back: true }
 * 表の札は、その上に乗っている札ごと、色が違って1つ大きい札の上へ移せる。空いた列には、いちばん大きい札（ranks が 13 なら K）から置ける
 * ロシアン・ソリティア（問題の suit が true）は、同じマークで1つ大きい札の上へ移す
 */

export const SUITS = 4;
const MAX_MOVES = 900;
export const suitOf = (card) => Math.floor(card / 13);
export const rankOf = (card) => card % 13;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;

// 下の札 below の上に、card を重ねられる色・マークか
const fits = (puzzle, below, card) => (puzzle.suit ? suitOf(below) === suitOf(card) : isRed(below) !== isRed(card));

// 重ね方の種類。ロシアンの問題のシードは、ふつうと離れた所に置く
export const RUSSIAN_BASE = 2 ** 32;
export const variantSeed = (variant, seed) => (variant === 'russian' ? RUSSIAN_BASE : 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (Number(seed) >= RUSSIAN_BASE ? 'russian' : 'standard');

export function validPuzzle(puzzle) {
    const { ranks, columns, down, suit } = puzzle ?? {};
    if (suit !== undefined && suit !== true) return false;
    if (!Number.isInteger(ranks) || ranks < 2 || ranks > 13 || !Array.isArray(columns) || columns.length < 2 || columns.length > 7) return false;
    if (!Array.isArray(down) || down.length !== columns.length || !columns.every(Array.isArray)) return false;
    const cards = columns.flat();
    if (!cards.every(c => Number.isInteger(c) && c >= 0 && c < 52 && rankOf(c) < ranks) || new Set(cards).size !== cards.length) return false;
    return down.every((n, i) => Number.isInteger(n) && n >= 0 && n <= Math.max(0, columns[i].length - 1));
}

// 組札は、組ごとの枚数。問題にない札（図の小さな問題）は、はじめから積んだことにする
export function startBoard(puzzle) {
    const dealt = new Set(puzzle.columns.flat());
    const found = [0, 1, 2, 3].map(s => {
        let n = 0;
        while (n < puzzle.ranks && !dealt.has(s * 13 + n)) n++;
        return n;
    });
    return { columns: puzzle.columns, down: puzzle.down, found };
}

export function canMove(puzzle, board, from, index, to) {
    const column = board.columns[from];
    if (!column || !Number.isInteger(index) || index < board.down[from] || index >= column.length) return false;
    const card = column[index];
    if (to === 'f') return index === column.length - 1 && board.found[suitOf(card)] === rankOf(card);
    const target = board.columns[to];
    if (!target || to === from) return false;
    if (!target.length) return rankOf(card) === puzzle.ranks - 1 && index > 0;
    const top = target[target.length - 1];
    return rankOf(top) === rankOf(card) + 1 && fits(puzzle, top, card);
}

export function move(board, from, index, to) {
    const columns = board.columns.slice();
    const down = board.down.slice();
    let found = board.found;
    const moved = columns[from].slice(index);
    columns[from] = columns[from].slice(0, index);
    if (to === 'f') {
        found = found.slice();
        found[suitOf(moved[0])]++;
    } else columns[to] = columns[to].concat(moved);
    if (down[from] && down[from] >= columns[from].length) down[from] = Math.max(0, columns[from].length - 1);
    return { columns, down, found };
}

export const isDone = (board) => board.columns.every(c => !c.length);

// 動かせる手が1つでもあるか（空いた列どうしの移し替えも含む）
export const hasMove = (puzzle, board) => board.columns.some((column, from) => column.some((_, index) =>
    [...board.columns.keys(), 'f'].some(to => canMove(puzzle, board, from, index, to))));

export function playedState(puzzle, state) {
    if (!validPuzzle(puzzle)) return null;
    const moves = state?.moves;
    if (typeof moves !== 'string' || moves.length % 3 || moves.length > MAX_MOVES * 3) return null;
    let board = startBoard(puzzle);
    for (let i = 0; i < moves.length; i += 3) {
        const from = Number(moves[i]);
        const index = parseInt(moves[i + 1], 36);
        const to = moves[i + 2] === 'f' ? 'f' : Number(moves[i + 2]);
        if (!canMove(puzzle, board, from, index, to)) return null;
        board = move(board, from, index, to);
    }
    return { ...board, count: moves.length / 3 };
}

export const encodeMove = ([from, index, to]) => `${from}${index.toString(36)}${to}`;

export function applyMove(puzzle, state, input) {
    const now = playedState(puzzle, state);
    if (!now || !input || typeof input !== 'object') return state;
    if (input.back === true) return state.moves ? { moves: state.moves.slice(0, -3) } : state;
    const { from, index, to } = input;
    if (!Number.isInteger(from) || (to !== 'f' && !Number.isInteger(to))) return state;
    if (now.count >= MAX_MOVES || !canMove(puzzle, now, from, index, to)) return state;
    return { moves: state.moves + encodeMove([from, index, to]) };
}

// できる手の一覧 [from, index, to]。必ず積んでよい組札の手があれば、それだけ
function movesOf(puzzle, board) {
    const list = [];
    const { columns, down, found } = board;
    for (let from = 0; from < columns.length; from++) {
        const column = columns[from];
        if (!column.length) continue;
        const card = column[column.length - 1];
        const rank = rankOf(card);
        if (found[suitOf(card)] === rank) {
            const others = isRed(card) ? [0, 3] : [1, 2];
            if (rank <= 1 || others.every(s => found[s] >= rank)) return [[from, column.length - 1, 'f']];
            list.push([from, column.length - 1, 'f']);
        }
    }
    for (let from = 0; from < columns.length; from++) {
        for (let index = down[from]; index < columns[from].length; index++) {
            let emptyUsed = false;
            for (let to = 0; to < columns.length; to++) {
                if (!columns[to].length) {
                    if (emptyUsed) continue;
                    emptyUsed = true;
                }
                if (canMove(puzzle, board, from, index, to)) list.push([from, index, to]);
            }
        }
    }
    return list;
}

// 盤の悪さ：残りの札・伏せ札・同じ組の小さい札の上に乗っている札が多いほど悪く、空いた列があるとよい
function badness(puzzle, board) {
    let score = 0;
    for (let c = 0; c < board.columns.length; c++) {
        const column = board.columns[c];
        if (!column.length) { score -= 3; continue; }
        const low = [13, 13, 13, 13];
        for (const card of column) {
            const s = suitOf(card);
            score += 2;
            if (rankOf(card) > low[s]) score += 2;
            else low[s] = rankOf(card);
        }
        score += board.down[c] * 3;
        // 表の札の並びのくずれ
        for (let i = board.down[c] + 1; i < column.length; i++) {
            if (rankOf(column[i - 1]) !== rankOf(column[i]) + 1 || !fits(puzzle, column[i - 1], column[i])) score += 1;
        }
    }
    return score;
}

const keyOf = (board) => board.columns.map((c, i) => `${board.down[i]}:${c.map(x => String.fromCharCode(65 + x)).join('')}`).sort().join('|');

function heapPush(heap, item) {
    let i = heap.push(item) - 1;
    while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up].score <= item.score) break;
        heap[i] = heap[up];
        i = up;
    }
    heap[i] = item;
}
function heapPop(heap) {
    const first = heap[0];
    const last = heap.pop();
    if (!heap.length) return first;
    let i = 0;
    for (;;) {
        let child = i * 2 + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1].score < heap[child].score) child++;
        if (heap[child].score >= last.score) break;
        heap[i] = heap[child];
        i = child;
    }
    heap[i] = last;
    return first;
}

/**
 * よさそうな盤から順に調べて解く（打ち切りは節の数）
 * { status: 'solved', moves } | { status: 'dead' } | { status: 'limit' }
 */
export function solveBoard(puzzle, start, nodeLimit = 6000) {
    const seen = new Set([keyOf(start)]);
    const heap = [{ board: start, score: badness(puzzle, start), depth: 0, parent: null }];
    let nodes = 0;
    while (heap.length) {
        const node = heapPop(heap);
        if (isDone(node.board)) {
            const moves = [];
            for (let n = node; n.parent; n = n.parent) moves.push(n.move);
            return { status: 'solved', moves: moves.reverse() };
        }
        if (++nodes > nodeLimit) return { status: 'limit' };
        for (const m of movesOf(puzzle, node.board)) {
            const board = move(node.board, ...m);
            const key = keyOf(board);
            if (seen.has(key)) continue;
            seen.add(key);
            heapPush(heap, { board, score: badness(puzzle, board) + (node.depth + 1) * 0.1, depth: node.depth + 1, parent: node, move: m });
        }
    }
    return { status: 'dead' };
}

// ヒントの手順は盤ごとに覚える（当て続けても、探すのは最初の1回だけ）
const cache = new Map();
const exactKey = (puzzle, board) => `${puzzle.ranks}|${puzzle.suit ? 's' : ''}|${board.columns.map((c, i) => `${board.down[i]}:${c.join(',')}`).join('/')}`;

export function nextMove(puzzle, board) {
    const key = exactKey(puzzle, board);
    if (cache.has(key)) return cache.get(key);
    if (cache.size > 5000) cache.clear();
    const result = solveBoard(puzzle, board);
    if (result.status !== 'solved') {
        const miss = { status: result.status };
        cache.set(key, miss);
        return miss;
    }
    let now = board;
    result.moves.forEach((m, i) => {
        cache.set(exactKey(puzzle, now), { status: 'solved', move: m, left: result.moves.length - i });
        now = move(now, ...m);
    });
    return cache.get(key) ?? { status: 'dead' };
}
