/**
 * ふたりの対局で、手札をぜんぶ仮に決めたときの、最後までの読み（DOM に依存しない）
 * 牌は 0〜27 の番号、手札はビットで持つ。端の目と軸の様子だけを持てば、ルールどおりに進められる
 * 読む量は、時間ではなく節の数で打ち切る
 */

import { TILES } from './game.js';

const LOW = TILES.map(t => Number(t[0]));
const HIGH = TILES.map(t => Number(t[1]));
const PIPS = TILES.map((_, i) => LOW[i] + HIGH[i]);
const SIDE = { L: 0, R: 1, U: 2, D: 3 };

export const maskOf = (tiles) => tiles.reduce((mask, tile) => mask | (1 << TILES.indexOf(tile)), 0);

// ビューの場から、読みで使う状態を作る。end：端の目（まだない端は -1）、dbl：その端がダブル
// covered：軸の左右がつながったか（1：左、2：右）
export function boardOf(view) {
    const { table, arms, spinner = null } = view;
    const board = { end: [-1, -1, -1, -1], dbl: [false, false, false, false], spin: -1, covered: 0, grown: 0, branch: Boolean(arms), fives: Boolean(view.fives) };
    if (table.length === 0) return board;
    const last = table[table.length - 1];
    board.end[0] = table[0].a;
    board.end[1] = last.b;
    board.dbl[0] = table[0].a === table[0].b;
    board.dbl[1] = last.a === last.b;
    if (!arms || !spinner) return board;
    board.spin = Number(spinner[0]);
    const at = table.findIndex(e => e.tile === spinner);
    board.covered = (at > 0 ? 1 : 0) | (at < table.length - 1 ? 2 : 0);
    ['U', 'D'].forEach((side, i) => {
        const end = arms[side].at(-1);
        if (end) board.grown |= 1 << (2 + i);
        board.end[2 + i] = end ? end.b : board.spin;
        board.dbl[2 + i] = end ? end.a === end.b : false;
    });
    return board;
}

const fits = (board, tile, side) => board.end[side] >= 0 && (side < 2 || board.covered === 3)
    && (LOW[tile] === board.end[side] || HIGH[tile] === board.end[side]);

// 牌を side の端に出したあとの場（元の場は変えない）
export function place(board, tile, side) {
    const next = { ...board, end: board.end.slice(), dbl: board.dbl.slice() };
    const x = LOW[tile];
    const y = HIGH[tile];
    const double = x === y;
    if (board.end[0] < 0) {
        next.end[0] = x;
        next.end[1] = y;
        next.dbl[0] = next.dbl[1] = double;
        if (board.branch && double) {
            next.spin = x;
            next.end[2] = next.end[3] = x;
        }
        return next;
    }
    // 軸の左右のどちらかに、はじめてつながった
    if (side < 2 && board.spin >= 0 && !(board.covered & (1 << side)) && board.dbl[side] && board.end[side] === board.spin) next.covered |= 1 << side;
    next.end[side] = x === board.end[side] ? y : x;
    next.dbl[side] = double;
    if (side >= 2) next.grown |= 1 << side;
    if (board.branch && board.spin < 0 && double) {
        next.spin = x;
        next.covered = side === 0 ? 2 : 1; // 出した向きの反対側は、もうつながっている
        next.end[2] = next.end[3] = x;
    }
    return next;
}

// オールファイブで数える端の合計
export function totalOf(board) {
    if (board.end[0] < 0) return 0;
    // 列が軸の1枚だけなら、1枚分を数える
    if (board.spin >= 0 && board.covered === 0) return board.spin * 2;
    let total = board.dbl[0] ? board.end[0] * 2 : board.end[0];
    total += board.dbl[1] ? board.end[1] * 2 : board.end[1];
    if (board.covered === 3) {
        for (let side = 2; side < 4; side++) {
            // 上下は、牌が出てから数える
            if (!(board.grown & (1 << side))) continue;
            total += board.dbl[side] ? board.end[side] * 2 : board.end[side];
        }
    }
    return total;
}

const pointsIn = (mask) => {
    let sum = 0;
    for (let m = mask; m; m &= m - 1) sum += PIPS[31 - Math.clz32(m & -m)];
    return sum;
};

// 手の一覧 [{ tile, side }]。結果が同じになる手は1つにまとめる
function movesOf(board, hand) {
    const list = [];
    for (let m = hand; m; m &= m - 1) {
        const tile = 31 - Math.clz32(m & -m);
        if (board.end[0] < 0) {
            list.push({ tile, side: 1 });
            continue;
        }
        for (let side = 0; side < 4; side++) {
            if (!fits(board, tile, side)) continue;
            // 軸がなければ、目も形も同じ左右の端は、どちらでも同じ
            if (side === 1 && board.spin < 0 && board.end[0] === board.end[1] && board.dbl[0] === board.dbl[1]) continue;
            list.push({ tile, side });
        }
    }
    // 重い牌から調べると、枝が早く切れる
    return list.sort((a, b) => PIPS[b.tile] - PIPS[a.tile]);
}

// 局の終わりの値（mine の側から見た値）。勝ち負けと、残りの点の差。オールファイブは取る点
function finalValue(board, mine, other, out) {
    const a = pointsIn(mine);
    const b = pointsIn(other);
    const sign = out ? 1 : Math.sign(b - a);
    if (board.fives) return sign > 0 ? Math.round(b / 5) * 5 : sign < 0 ? -Math.round(a / 5) * 5 : 0;
    return sign * 100 + (b - a);
}

// 手番の側から見た値（negamax・アルファベータ）。budget.nodes が尽きたら、その場の残りで見積もる
function search(board, mine, other, passed, alpha, beta, budget) {
    if (--budget.nodes < 0) return finalValue(board, mine, other, false);
    const moves = movesOf(board, mine);
    if (moves.length === 0) {
        if (passed) return finalValue(board, mine, other, false);
        return -search(board, other, mine, true, -beta, -alpha, budget);
    }
    let best = -Infinity;
    for (const { tile, side } of moves) {
        const value = valueOf(board, mine, other, tile, side, alpha, beta, budget);
        if (value > best) best = value;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
    }
    return best;
}

function valueOf(board, mine, other, tile, side, alpha, beta, budget) {
    const next = place(board, tile, side);
    const rest = mine & ~(1 << tile);
    let scored = 0;
    if (board.fives) {
        const total = totalOf(next);
        if (total % 5 === 0) scored = total;
    }
    if (rest === 0) return scored + finalValue(next, rest, other, true);
    return scored - search(next, other, rest, false, scored - beta, scored - alpha, budget);
}

// 手（{ tile: '35', side: 'L' }）を打ったときの値。mine・other は手札のビット
export function solveMove(board, mine, other, move, budget) {
    return valueOf(board, mine, other, TILES.indexOf(move.tile), SIDE[move.side], -Infinity, Infinity, budget);
}
