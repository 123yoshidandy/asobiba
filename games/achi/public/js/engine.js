/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は長さ9の配列（0 なし／1 白／2 黒）。手の符号：(from << 4) | to。置く手は from = 9（PLACE）
 * three：駒3個の遊び方（rules.js）。完全に読んだ表は、遊び方ごとに持つ
 *
 * - 完全に読む（solve）：盤の形は少ない（3^9 = 19683 通り以下×手番）ので、起こりうる局面をすべて数え上げ、
 *   終わりから逆にたどって、すべての局面の勝ち・負け・引き分け（と、終わりまでの手数）を求める。
 *   ここでの引き分けは「どちらも負けを避けて、いつまでも続けられる」局面
 * - 浅く読む（search）：深さを決めたネガマックス（アルファベータ法）。並びの見込みと動かせる手の数を点にする。時間ではなく局面の数で打ち切る
 */

import { CELLS, LINES, EMPTY, TOTAL, other, lineOf, moveList, placeList, phaseOf, stonesOn } from './rules.js';

export const WIN = 100000;
export const PLACE = 9;     // 置く手の from（点の番号 0〜8 と重ならない）

export const code = (from, to) => (from << 4) | to;
export const decode = (c) => ({ from: c >> 4, to: c & 15 });
export const isPlace = (c) => (c >> 4) === PLACE;

const hasLine = (board) => lineOf(board, 1) !== null || lineOf(board, 2) !== null;

// color の手の符号の一覧。どちらかがすでに3つ並べた局面は終わっている（手はない）
export function generate(board, color, three = false) {
    if (hasLine(board)) return [];
    if (phaseOf(board, three) === 'place') return placeList(board, three).map(to => code(PLACE, to));
    return moveList(board, color).map(m => code(m.from, m.to));
}

// 手を打った盤（新しい配列）
export function applied(board, color, c) {
    const { from, to } = decode(c);
    const next = board.slice();
    if (from !== PLACE) next[from] = EMPTY;
    next[to] = color;
    return next;
}

const keyOf = (board, color) => `${board.join('')}${color}`;

// ---- 完全に読む ----

const tables = new Map();

/**
 * 局面（盤と手番）ごとの結果の表：Map<キー, { v, d }>
 * v：手番の人から見て 1 勝ち・-1 負け・0 引き分け。d：終わるまでの手数（勝ち・負けのとき。勝つ側は最短・負ける側は最長）
 * 最初（空の盤・白の番）から起こりうる局面だけを数える（実際の対局はすべてここに入る）
 */
export function solved(three = false) {
    const known = tables.get(three);
    if (known) return known;
    const succ = new Map();     // キー → 次の局面のキーの一覧（手番の人の手ごと）
    const states = new Map();   // キー → { board, color }
    const queue = [];
    const start = Array(CELLS).fill(EMPTY);
    const startKey = keyOf(start, 1);
    states.set(startKey, { board: start, color: 1 });
    queue.push(startKey);
    for (let i = 0; i < queue.length; i++) {
        const key = queue[i];
        const { board, color } = states.get(key);
        const list = generate(board, color, three).map(c => {
            const next = applied(board, color, c);
            const nk = keyOf(next, other(color));
            if (!states.has(nk)) {
                states.set(nk, { board: next, color: other(color) });
                queue.push(nk);
            }
            return nk;
        });
        succ.set(key, list);
    }
    const result = new Map();
    // 動かせない・置けない局面（相手が3つ並べたあと、動かせない）は負け（0 手で終わり）
    for (const [key, list] of succ) if (!list.length) result.set(key, { v: -1, d: 0 });
    // 手数の短い順に確定させる。あるラウンドでは、前のラウンドまでに確定した局面だけを使う
    for (let round = 1; ; round++) {
        const found = [];
        for (const [key, list] of succ) {
            if (result.has(key)) continue;
            const kids = list.map(k => result.get(k));
            const winKids = kids.filter(r => r && r.v === -1);
            if (winKids.length) {
                found.push([key, { v: 1, d: 1 + Math.min(...winKids.map(r => r.d)) }]);
            } else if (kids.every(r => r && r.v === 1)) {
                found.push([key, { v: -1, d: 1 + Math.max(...kids.map(r => r.d)) }]);
            }
        }
        if (!found.length) break;
        found.forEach(([key, r]) => result.set(key, r));
    }
    for (const key of succ.keys()) if (!result.has(key)) result.set(key, { v: 0, d: 0 });
    tables.set(three, result);
    return result;
}

// 手番 color の局面の結果（起こりえない局面は、読み切れないので null）
export const resultOf = (board, color, three = false) => solved(three).get(keyOf(board, color)) ?? null;

// 引き分けの局面で、相手がまちがえる見込みを数える深さ（手数）
const TRAP_DEPTH = 8;
// 相手が先まで見えている手数（これより短く負ける手は避けるものとして数える）
const OPP_SIGHT = 1;
const trapMemo = new Map();

/**
 * 引き分けの局面の見込み（me から見て -1〜1）：自分は、負けにならない手の中で最も見込みの高い手を指し、
 * 相手は、合法手を同じ確率で指すものとして平均する（相手のまちがえを待つ読み）。勝ち負けが決まった局面は、そのとおりの値
 */
function expectation(board, mover, me, depth, three) {
    const r = resultOf(board, mover, three);
    if (r && r.v !== 0) return (r.v === 1) === (mover === me) ? 1 : -1;
    if (depth === 0) return 0;
    const key = `${keyOf(board, mover)}${me}${depth}${three ? 't' : ''}`;
    const known = trapMemo.get(key);
    if (known !== undefined) return known;
    const list = generate(board, mover, three);
    let value;
    if (!list.length) value = mover === me ? -1 : 1;
    else {
        let moves = list;
        if (mover !== me) {
            // 相手は浅く読む人として、すぐ（OPP_SIGHT 手以内に）負けになる手は避けるものとして数える
            const safe = list.filter(c => {
                const r2 = resultOf(applied(board, mover, c), me, three);
                return !(r2 && r2.v === 1 && r2.d <= OPP_SIGHT);
            });
            if (safe.length) moves = safe;
        }
        const kids = moves.map(c => expectation(applied(board, mover, c), other(mover), me, depth - 1, three));
        value = mover === me ? Math.max(...kids) : kids.reduce((x, y) => x + y, 0) / kids.length;
    }
    trapMemo.set(key, value);
    return value;
}

/**
 * 完全に読んだ、根の手それぞれの点（手番の人から見て）
 * 勝ち：WIN - 手数（早いほど高い）／負け：-WIN + 手数（遅いほど高い）／引き分け：相手がまちがえやすい手ほど高い（-1000〜1000）
 */
function exactScores(board, color, roots, three) {
    const foe = other(color);
    return roots.map(c => {
        const next = applied(board, color, c);
        const r = resultOf(next, foe, three);
        if (!r) return { code: c, score: 0 };
        if (r.v === -1) return { code: c, score: WIN - (r.d + 1) };
        if (r.v === 1) return { code: c, score: -WIN + (r.d + 1) };
        return { code: c, score: Math.round(1000 * expectation(next, foe, color, TRAP_DEPTH, three)) };
    });
}

// ---- 浅く読む ----

const ABORT = Symbol('abort');

// color の動かせる手の数（動かす段階のとき。置く段階は 0）
const mobility = (board, color, three) => (phaseOf(board, three) === 'move' ? moveList(board, color).length : 0);

// 並びの見込み：相手の駒がない並びに、自分の駒が 1 個なら 1、2 個なら 6 点（相手の分は引く）
const LINE_VALUE = [0, 1, 6, 0];
const lineScore = (board, color) => {
    const foe = other(color);
    let score = 0;
    for (const line of LINES) {
        let mine = 0;
        let theirs = 0;
        for (const pt of line) {
            if (board[pt] === color) mine++;
            else if (board[pt] === foe) theirs++;
        }
        if (!theirs) score += LINE_VALUE[mine];
        else if (!mine) score -= LINE_VALUE[theirs];
    }
    return score;
};

// 手番 me から見た局面の点：並びの見込みの差と、動かせる手の数の差
export function evaluate(board, me, three = false) {
    return 10 * lineScore(board, me) + 3 * (mobility(board, me, three) - mobility(board, other(me), three));
}

class Searcher {
    constructor(limit, three = false) {
        this.three = three;
        this.nodes = 0;
        this.limit = limit;
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // color の番の局面を depth 手読む
    nega(board, depth, color, alpha, beta, ply) {
        this.tick();
        const list = generate(board, color, this.three);
        if (!list.length) return -WIN + ply; // 相手に3つ並べられた、または動かせない（負け）
        if (depth === 0) return evaluate(board, color, this.three);
        const foe = other(color);
        let best = -Infinity;
        for (const c of list) {
            const v = -this.nega(applied(board, color, c), depth - 1, foe, -beta, -alpha, ply + 1);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }
}

function searchScores(board, color, roots, { depth, maxDepth, nodeLimit }, three) {
    const foe = other(color);
    const s = new Searcher(Infinity, three);
    let scored = roots.map(c => ({ code: c, score: 0 }));
    let reached = 0;
    for (let d = 1; d <= (maxDepth ?? depth); d++) {
        s.limit = d > depth ? (nodeLimit ?? Infinity) : Infinity;
        if (d <= depth) s.nodes = 0;
        try {
            // 根は、すべての手を同じ窓で読む（雑音を足して選ぶので、同点の差も要る）
            scored = scored.map(({ code: c }) => ({ code: c, score: -s.nega(applied(board, color, c), d - 1, foe, -Infinity, Infinity, 1) }));
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored, depth: reached, nodes: s.nodes };
}

/**
 * 根の手それぞれの点
 * position：{ board（長さ9）, color（手番の色）, three（駒3個の遊び方） }
 * opt：{ exact: true }（完全に読む）か { depth, maxDepth, nodeLimit }（浅く読む）
 * 戻り値：{ scored: [{ code, score }], depth, nodes }
 */
export function analyze(position, opt) {
    const { board, color, three = false } = position;
    const roots = generate(board, color, three);
    if (!roots.length) return { scored: [], depth: 0, nodes: 0 };
    if (opt.exact && resultOf(board, color, three)) return { scored: exactScores(board, color, roots, three), depth: Infinity, nodes: 0 };
    return searchScores(board, color, roots, opt.exact ? { depth: 12 } : opt, three);
}

export { CELLS, TOTAL, stonesOn };
