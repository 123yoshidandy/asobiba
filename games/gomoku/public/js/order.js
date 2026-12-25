/**
 * 秩序と混沌（6×6）の盤の調べと CPU（DOM に依存しない）
 * 秩序（先手）は、縦・横・斜めのどれかに同じ色を5つ以上並べたら勝ち。混沌（後手）は、五ができなくなれば勝ち
 * どちらも、黒と白の好きなほうを置ける。盤の値は 0 空き・1 黒・2 白
 *
 * CPU の強さ
 * - やさしい：ほとんど無作為。秩序は、できる五をときどき逃さない
 * - ふつう：1手ごとの形の点で選ぶ（次に五になる形は止める）。ときどき無作為に打つ
 * - つよい：4手先まで αβ 探索（打ち切りは節の数）
 * 乱数は盤から作る（同じ局面なら同じ手）
 */

import { createRandom } from './random.js';

export const ORDER_SIZE = 6;
const CELLS = ORDER_SIZE * ORDER_SIZE;

// 5つ並ぶ場所（6×6 で 32）
export const WINDOWS = (() => {
    const list = [];
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        for (let r = 0; r < ORDER_SIZE; r++) {
            for (let c = 0; c < ORDER_SIZE; c++) {
                const er = r + dr * 4;
                const ec = c + dc * 4;
                if (er >= ORDER_SIZE || ec < 0 || ec >= ORDER_SIZE) continue;
                list.push(Array.from({ length: 5 }, (_, i) => (r + dr * i) * ORDER_SIZE + c + dc * i));
            }
        }
    }
    return list;
})();
const THROUGH = Array.from({ length: CELLS }, (_, sq) => WINDOWS.flatMap((w, i) => (w.includes(sq) ? [i] : [])));

// まだ五ができる場所が残っているか（黒と白の両方が入った場所は、もう五にならない）
export const fivePossible = (board) => WINDOWS.some(w => !(w.some(sq => board[sq] === 1) && w.some(sq => board[sq] === 2)));

const WEIGHT = [1, 3, 12, 50, 200, 0];
const WIN = 1000000;
const BEAM = 14;              // 読みの途中で調べる手の数
const NODE_LIMIT = 30000;     // つよいの節の数
const DEPTH = 4;
const EASY_TAKE = 0.3;        // やさしいの秩序が、できる五を取る割合
const NORMAL_RANDOM = 0.2;    // ふつうが無作為に打つ割合

class Position {
    constructor(board) {
        this.board = [...board];
        this.count = [new Int8Array(WINDOWS.length), new Int8Array(WINDOWS.length)];
        this.score = WINDOWS.length * WEIGHT[0];   // 秩序から見た形の点
        this.fours = 0;       // あと1つで五になる場所の数
        this.alive = WINDOWS.length;
        this.empties = CELLS;
        board.forEach((c, sq) => {
            if (!c) return;
            this.board[sq] = 0;
            this.place(sq, c);
        });
    }

    worth(i) {
        const a = this.count[0][i];
        const b = this.count[1][i];
        return a && b ? 0 : WEIGHT[a || b];
    }

    update(sq, color, step) {
        for (const i of THROUGH[sq]) {
            const a = this.count[0][i];
            const b = this.count[1][i];
            this.score -= this.worth(i);
            if (!(a && b) && (a || b) === 4) this.fours--;
            if (!(a && b)) this.alive--;
            this.count[color - 1][i] += step;
            const c = this.count[0][i];
            const d = this.count[1][i];
            this.score += this.worth(i);
            if (!(c && d) && (c || d) === 4) this.fours++;
            if (!(c && d)) this.alive++;
        }
    }

    place(sq, color) {
        this.board[sq] = color;
        this.empties--;
        this.update(sq, color, 1);
    }

    remove(sq) {
        const color = this.board[sq];
        this.board[sq] = 0;
        this.empties++;
        this.update(sq, color, -1);
    }

    // 置くと五になるか
    makesFive(sq, color) {
        return THROUGH[sq].some(i => this.count[color - 1][i] === 4 && !this.count[2 - color][i]);
    }

    // あと1つで五になる点と色（sq * 4 + color の集まり）
    threats() {
        const found = new Set();
        if (!this.fours) return found;
        WINDOWS.forEach((w, i) => {
            const a = this.count[0][i];
            const b = this.count[1][i];
            if ((a && b) || (a !== 4 && b !== 4)) return;
            found.add(w.find(sq => !this.board[sq]) * 4 + (a ? 1 : 2));
        });
        return found;
    }

    moves() {
        const list = [];
        for (let sq = 0; sq < CELLS; sq++) {
            if (this.board[sq]) continue;
            list.push({ sq, stone: 1 }, { sq, stone: 2 });
        }
        return list;
    }

    // 秩序の手番か混沌の手番かで、点の良い順に並べる（置いたあとの形の点）
    ordered(order) {
        const list = this.moves();
        for (const move of list) {
            this.place(move.sq, move.stone);
            move.value = order ? this.score : -this.score;
            this.remove(move.sq);
        }
        return list.sort((a, b) => b.value - a.value || a.sq - b.sq || a.stone - b.stone);
    }
}

// 手番の側から見た点。order：手番が秩序か
function search(pos, order, depth, alpha, beta, ply, budget) {
    budget.left--;
    if (!pos.alive || !pos.empties) return order ? -WIN + ply : WIN - ply;
    const threats = pos.threats();
    if (order && threats.size) return WIN - ply;
    let moves = null;
    if (!order && threats.size) {
        // 混沌は、五になる点に違う色を置くしかない。2か所（または同じ点の両方の色）なら止められない
        if (threats.size > 1) return -WIN + ply;
        const [key] = threats;
        moves = [{ sq: key >> 2, stone: 3 - (key & 3) }];
    }
    if (depth <= 0 && !moves) return order ? pos.score : -pos.score;
    if (depth <= -4 || budget.left <= 0) return order ? pos.score : -pos.score;
    moves ??= pos.ordered(order).slice(0, BEAM);
    let best = -Infinity;
    for (const { sq, stone } of moves) {
        pos.place(sq, stone);
        const value = -search(pos, !order, depth - 1, -beta, -alpha, ply + 1, budget);
        pos.remove(sq);
        if (value > best) best = value;
        if (value > alpha) alpha = value;
        if (alpha >= beta) break;
    }
    return best;
}

const seedOf = (board) => board.reduce((h, c, sq) => (Math.imul(h ^ (c * 37 + sq), 16777619) >>> 0), 2166136261);

// role：'order' か 'chaos'。返す：{ sq, stone }
export function chooseOrderMove(board, role, { level = 'normal', slip = true } = {}) {
    const pos = new Position(board);
    const order = role === 'order';
    const random = createRandom(seedOf(board));
    const moves = pos.moves();
    if (!moves.length) return null;
    const pickRandom = () => moves[Math.floor(random() * moves.length)];
    const win = order ? moves.find(m => pos.makesFive(m.sq, m.stone)) : null;
    if (level === 'easy') {
        if (win && random() < EASY_TAKE) return { sq: win.sq, stone: win.stone };
        const { sq, stone } = pickRandom();
        return { sq, stone };
    }
    if (win) return { sq: win.sq, stone: win.stone };
    const threats = pos.threats();
    if (!order && threats.size) {
        const [key] = threats;
        return { sq: key >> 2, stone: 3 - (key & 3) };
    }
    if (level === 'normal') {
        if (slip && random() < NORMAL_RANDOM) {
            const { sq, stone } = pickRandom();
            return { sq, stone };
        }
        // 置いたあとの形の点が良い手。相手がすぐ勝てる形は避ける
        const list = pos.ordered(order);
        const safe = (m) => {
            pos.place(m.sq, m.stone);
            const after = pos.threats();
            pos.remove(m.sq);
            return order ? true : after.size === 0;
        };
        const usable = list.filter(safe);
        const top = (usable.length ? usable : list);
        const ties = top.filter(m => m.value >= top[0].value - 2);
        const { sq, stone } = ties[Math.floor(random() * ties.length)];
        return { sq, stone };
    }
    const budget = { left: NODE_LIMIT };
    let ranked = pos.ordered(order);
    let chosen = ranked[0];
    for (let depth = 2; depth <= DEPTH; depth += 1) {
        let best = null;
        let alpha = -Infinity;
        for (const move of ranked.slice(0, depth === 2 ? ranked.length : BEAM + 6)) {
            pos.place(move.sq, move.stone);
            const value = -search(pos, !order, depth - 1, -Infinity, -alpha, 1, budget);
            pos.remove(move.sq);
            move.searched = value;
            if (value > alpha) {
                alpha = value;
                best = move;
            }
            if (budget.left <= 0) break;
        }
        if (budget.left <= 0) break;
        chosen = best ?? chosen;
        ranked = [...ranked].sort((a, b) => (b === best) - (a === best) || (b.searched ?? -Infinity) - (a.searched ?? -Infinity));
        if (Math.abs(alpha) > WIN / 2) break;
    }
    return { sq: chosen.sq, stone: chosen.stone };
}
