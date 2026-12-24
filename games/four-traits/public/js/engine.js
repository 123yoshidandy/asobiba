/**
 * 読み（DOM に依存しない）。打ち切りは時間でなく、調べた局面の数
 *
 * 1番は「渡された駒を置いて、次に相手へ渡す駒を選ぶ」。そろう置き場所があれば、その場で勝ち
 * 「渡すと相手がすぐ勝てる駒」は、盤の3つ並びから求めたビット（dangerMask）で先に除く
 */

import { CELLS, ALL, EMPTY, groupsOf } from './rules.js';

export const WIN = 1000;

// ビットの集合：特徴 i が1の駒の集合
const HAS = [0, 1, 2, 3].map(i => {
    let set = 0;
    for (let p = 0; p < 16; p++) if ((p >> i) & 1) set |= 1 << p;
    return set;
});

export const bits = (mask) => {
    const list = [];
    for (let p = 0; p < 16; p++) if ((mask >> p) & 1) list.push(p);
    return list;
};

// 置くとそろう駒の集合（空きマスのどこかに置けば勝ち）
export function dangerMask(board, groups) {
    let danger = 0;
    for (const g of groups) {
        let and = 15;
        let nor = 15;
        let filled = 0;
        for (let k = 0; k < 4; k++) {
            const p = board[g[k]];
            if (p < 0) continue;
            filled++;
            and &= p;
            nor &= ~p;
        }
        if (filled !== 3) continue;
        for (let i = 0; i < 4; i++) {
            if ((and >> i) & 1) danger |= HAS[i];
            if ((nor >> i) & 1) danger |= ALL & ~HAS[i];
        }
    }
    return danger;
}

// board の cell に piece を置くと、そろうか
export function wins(board, cell, piece, groups) {
    for (const g of groups) {
        if (!g.includes(cell)) continue;
        let and = piece;
        let nor = ~piece & 15;
        let full = true;
        for (let k = 0; k < 4; k++) {
            if (g[k] === cell) continue;
            const p = board[g[k]];
            if (p < 0) { full = false; break; }
            and &= p;
            nor &= ~p;
        }
        if (full && (and | nor) !== 0) return true;
    }
    return false;
}

const count = (mask) => {
    let n = 0;
    for (let m = mask; m; m &= m - 1) n++;
    return n;
};

class Budget extends Error {}

// left：まだ誰も持っていない駒の集合。hand：置く駒
export function createSearch(square, nodeLimit = Infinity) {
    const groups = groupsOf(square);
    const table = new Map();
    let nodes = 0;

    // 手番の側から見た値。勝ちは WIN - 手数（早いほど大きい）
    function negamax(board, left, hand, depth, alpha, beta, ply) {
        if (++nodes > nodeLimit) throw new Budget();
        const empties = [];
        for (let c = 0; c < CELLS; c++) if (board[c] < 0) empties.push(c);
        for (const c of empties) if (wins(board, c, hand, groups)) return WIN - ply;
        if (empties.length === 1) return 0;
        const exact = depth >= empties.length;
        if (depth <= 0) {
            // 読みの終わり：渡せる安全な駒の数の偶奇で、わずかに差をつける
            const safe = count(left & ~dangerMask(board, groups));
            return safe % 2 ? 4 : -4;
        }
        const key = `${board.join(',')}|${hand}`;
        const hit = table.get(key);
        if (hit && (hit.exact || hit.depth >= depth)) {
            if (hit.flag === 0) return hit.value;
            if (hit.flag > 0 && hit.value >= beta) return hit.value;
            if (hit.flag < 0 && hit.value <= alpha) return hit.value;
        }
        const first = alpha;
        let best = -(WIN - ply - 1);      // どれを渡しても相手がそろうとき
        let tried = false;
        search: for (const c of empties) {
            board[c] = hand;
            const safe = left & ~dangerMask(board, groups);
            for (let m = safe; m; m &= m - 1) {
                const bit = m & -m;
                const next = 31 - Math.clz32(bit);
                let value;
                try {
                    value = -negamax(board, left & ~bit, next, depth - 1, -beta, -alpha, ply + 1);
                } catch (error) {
                    board[c] = EMPTY;
                    throw error;
                }
                if (!tried || value > best) best = value;
                tried = true;
                if (value > alpha) alpha = value;
                if (alpha >= beta) {
                    board[c] = EMPTY;
                    break search;
                }
            }
            board[c] = EMPTY;
        }
        table.set(key, { value: best, depth, exact, flag: best <= first ? -1 : best >= beta ? 1 : 0 });
        return best;
    }

    // 駒を渡す手の値（渡す側から見て）
    function giveValue(board, left, piece, depth) {
        return -negamax(board, left & ~(1 << piece), piece, depth, -WIN, WIN, 1);
    }

    // 置く手の値：置いた先で、いちばんよい渡し方の値
    function placeValue(board, left, hand, cell, depth) {
        if (wins(board, cell, hand, groups)) return WIN;
        board[cell] = hand;
        try {
            if (!board.includes(EMPTY)) return 0;
            const safe = left & ~dangerMask(board, groups);
            let best = -(WIN - 1);
            for (const p of bits(safe)) {
                const value = -negamax(board, left & ~(1 << p), p, depth - 1, -WIN, -best, 1);
                if (value > best) best = value;
            }
            return best;
        } finally {
            board[cell] = EMPTY;
        }
    }

    return { giveValue, placeValue, groups, nodes: () => nodes };
}

/**
 * 反復深化：調べた局面が上限に届くまで深くする。最後に読み切った深さの { move, value } の一覧を返す
 * moves：手の一覧。evaluate(search, move, depth)：その手の値
 */
export function iterate(square, nodeLimit, moves, maxDepth, evaluate) {
    const search = createSearch(square, nodeLimit);
    let result = null;
    for (let depth = 1; depth <= maxDepth; depth++) {
        try {
            const scored = moves.map(move => ({ move, value: evaluate(search, move, depth) }));
            result = scored;
            // すべての手の勝ち負けが決まったら、それ以上は読まない
            if (scored.every(s => Math.abs(s.value) > WIN / 2)) break;
        } catch (error) {
            if (!(error instanceof Budget)) throw error;
            break;
        }
    }
    return result ?? moves.map(move => ({ move, value: 0 }));
}
