/**
 * 色水そろえのロジック（DOM に触れない）
 *   問題  { tubes: ['abca', …, '', ''] } びんごとの色（下から上へ。'a' からの文字が色）。1本に CAPACITY 杯まで
 *   状態  { moves: '0512…' } 移した手。2文字で1手（元のびん・先のびんの番号を36進で）
 *   入力  { from, to } か { back: true }（直前の手を取り消す）
 *   問題に variant: 'hidden'（下の色が見えない）があれば、いちばん上に出たことのない色は「？」で描く。移し方と解き方は同じ
 * どの種類かはシードで決まる（variantSeed）。2^40 より小さいシードは、ふつうの問題
 * 1手は、元のびんのいちばん上の同じ色のかたまりを、先のびんに入るだけ移す
 */

export const CAPACITY = 4;
export const MAX_COLORS = 10;
const MAX_MOVES = 990; // オンラインで送れる状態の長さに収める
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

// シードの置き場：ふだんの乱数のシード（2^32 未満）とは重ならない所。乱数に使うのは下の32ビットだけ
const HIDDEN_BASE = 2 ** 40;
export const variantSeed = (variant, seed) => (variant === 'hidden' ? HIDDEN_BASE : 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (seed >= HIDDEN_BASE ? 'hidden' : 'standard');

export function validPuzzle(puzzle) {
    const tubes = puzzle?.tubes;
    if (!Array.isArray(tubes) || tubes.length < 3 || tubes.length > MAX_COLORS + 3) return false;
    if (!tubes.every(t => typeof t === 'string' && t.length <= CAPACITY && /^[a-j]*$/.test(t))) return false;
    const counts = {};
    for (const ch of tubes.join('')) counts[ch] = (counts[ch] ?? 0) + 1;
    return Object.keys(counts).length > 0 && Object.values(counts).every(n => n === CAPACITY);
}

// いちばん上に続く同じ色の数
export function topRun(tube) {
    let n = 0;
    while (n < tube.length && tube[tube.length - 1 - n] === tube[tube.length - 1]) n++;
    return n;
}

// 移す量（移せなければ 0）
export function pourCount(tubes, from, to) {
    const a = tubes[from];
    const b = tubes[to];
    if (from === to || !a || b === undefined || b.length >= CAPACITY) return 0;
    if (b.length && b[b.length - 1] !== a[a.length - 1]) return 0;
    return Math.min(topRun(a), CAPACITY - b.length);
}

// 移せる組が1つでもあるか
export const hasMove = (tubes) => tubes.some((_, from) => tubes.some((__, to) => pourCount(tubes, from, to) > 0));

function pour(tubes, from, to, n) {
    const next = tubes.slice();
    next[to] = tubes[to] + tubes[from].slice(-n);
    next[from] = tubes[from].slice(0, -n);
    return next;
}

export const isDone = (tubes) => tubes.every(t => !t || (t.length === CAPACITY && topRun(t) === CAPACITY));

// 状態の手を順に当てた盤。おかしい状態は null
export function playedState(puzzle, state) {
    if (!validPuzzle(puzzle)) return null;
    const moves = state?.moves;
    if (typeof moves !== 'string' || moves.length % 2 || moves.length > MAX_MOVES * 2) return null;
    let tubes = puzzle.tubes;
    for (let i = 0; i < moves.length; i += 2) {
        const from = DIGITS.indexOf(moves[i]);
        const to = DIGITS.indexOf(moves[i + 1]);
        if (from < 0 || to < 0 || from >= tubes.length || to >= tubes.length) return null;
        const n = pourCount(tubes, from, to);
        if (!n) return null;
        tubes = pour(tubes, from, to, n);
    }
    return { tubes, count: moves.length / 2 };
}

// びんごとの、まだ見えていない下からの数。一度でもいちばん上に出た色（続く同じ色も）は、そのあとも見える
export function hiddenCounts(puzzle, state) {
    if (!validPuzzle(puzzle)) return [];
    let tubes = puzzle.tubes;
    const counts = tubes.map(t => t.length - topRun(t));
    const moves = playedState(puzzle, state) ? state.moves : '';
    for (let i = 0; i < moves.length; i += 2) {
        const from = DIGITS.indexOf(moves[i]);
        const to = DIGITS.indexOf(moves[i + 1]);
        tubes = pour(tubes, from, to, pourCount(tubes, from, to));
        counts[from] = Math.min(counts[from], tubes[from].length - topRun(tubes[from]));
    }
    return counts;
}

export function applyMove(puzzle, state, input) {
    const now = playedState(puzzle, state);
    if (!now || !input || typeof input !== 'object') return state;
    if (input.back === true) return state.moves ? { moves: state.moves.slice(0, -2) } : state;
    const { from, to } = input;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= now.tubes.length || to >= now.tubes.length) return state;
    if (now.count >= MAX_MOVES || isDone(now.tubes) || !pourCount(now.tubes, from, to)) return state;
    return { moves: state.moves + DIGITS[from] + DIGITS[to] };
}

// そろうまでに、少なくとも必要な手数：色のかたまりの数 − 底にある色の種類の数
function lowerBound(tubes) {
    let runs = 0;
    const bottoms = new Set();
    for (const t of tubes) {
        if (!t) continue;
        bottoms.add(t[0]);
        runs++;
        for (let i = 1; i < t.length; i++) if (t[i] !== t[i - 1]) runs++;
    }
    return runs - bottoms.size;
}

/**
 * 最短の手順を A* で探す。びんの並びを入れ替えただけの盤は、同じ盤とみなす
 * { status: 'solved', moves: [[from, to], …] } | { status: 'dead' }（解けない） | { status: 'limit' }（節の数の上限）
 */
export function solveTubes(start, nodeLimit = 120000) {
    const keyOf = (tubes) => tubes.slice().sort().join(',');
    const seen = new Map([[keyOf(start), 0]]);
    const buckets = [];
    const push = (node) => (buckets[node.g + node.h] ??= []).push(node);
    push({ tubes: start, g: 0, h: lowerBound(start), parent: null, move: null });
    let nodes = 0;
    for (let f = 0; f < buckets.length; f++) {
        const bucket = buckets[f];
        while (bucket?.length) {
            const node = bucket.pop();
            if (seen.get(keyOf(node.tubes)) < node.g) continue;
            if (isDone(node.tubes)) {
                const moves = [];
                for (let n = node; n.parent; n = n.parent) moves.push(n.move);
                return { status: 'solved', moves: moves.reverse() };
            }
            if (++nodes > nodeLimit) return { status: 'limit' };
            const { tubes } = node;
            const empty = tubes.indexOf('');
            for (let from = 0; from < tubes.length; from++) {
                const a = tubes[from];
                if (!a) continue;
                const run = topRun(a);
                if (run === CAPACITY) continue; // そろったびんは動かさない
                for (let to = 0; to < tubes.length; to++) {
                    // 空きびんは1本だけ試す。1色だけのびんを空きびんに移しても変わらない
                    if (tubes[to] === '' && (to !== empty || run === a.length)) continue;
                    const n = pourCount(tubes, from, to);
                    if (!n) continue;
                    const next = pour(tubes, from, to, n);
                    const key = keyOf(next);
                    const g = node.g + 1;
                    if (seen.has(key) && seen.get(key) <= g) continue;
                    seen.set(key, g);
                    const h = lowerBound(next);
                    // 見積もりは一手で1より多く減らないので、f は今の f 以上
                    push({ tubes: next, g, h, parent: node, move: [from, to] });
                }
            }
        }
    }
    return { status: 'dead' };
}

// ヒントの手順は盤ごとに覚える（当て続けても、探すのは最初の1回だけ）
const cache = new Map();

export function nextMove(tubes) {
    const key = tubes.join(',');
    if (cache.has(key)) return cache.get(key);
    if (cache.size > 5000) cache.clear();
    const result = solveTubes(tubes);
    if (result.status !== 'solved') {
        const miss = { status: result.status };
        cache.set(key, miss);
        return miss;
    }
    let now = tubes;
    result.moves.forEach(([from, to], i) => {
        cache.set(now.join(','), { status: 'solved', move: [from, to], left: result.moves.length - i });
        now = pour(now, from, to, pourCount(now, from, to));
    });
    return cache.get(key) ?? { status: 'dead' };
}

export const encodeMoves = (moves) => moves.map(([from, to]) => DIGITS[from] + DIGITS[to]).join('');
