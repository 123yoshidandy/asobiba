/**
 * 盤と、駒の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 8×8。マスの番号は r*8+c（r は上から、c は左から）。駒：0 空き／1 先手（黒）／2 後手（白）。陣営（side）は駒と同じ 1・2
 * 始めの並び：黒は上と下の辺に（角を除く）6枚ずつ、白は左と右の辺に（角を除く）6枚ずつ。各12個。先手（黒）が先に動かす
 *
 * 動き：駒は縦・横・斜めの8方向に動く。進む距離は、その駒を通る一直線（動く方向の線。両側を含む盤の端から端まで）の上にある
 *       駒の総数（自分の駒も相手の駒も、動かす駒自身も数える）にちょうど等しい
 *       自分の駒は飛び越せるが、相手の駒は飛び越せない。止まるマスに自分の駒があってはいけない
 *       止まるマスに相手の駒があれば、それを取る（取った駒は盤から外れる）
 * 勝ち：自分の駒がすべて1つに連結（縦・横・斜めに隣り合ってつながる）した側の勝ち。駒が1つだけになれば、それも連結
 *       1手で両方が同時に連結したら、動かした側の勝ち。相手の駒を取った結果、相手だけが連結したときは、相手の勝ち
 * 動かせる駒がない側は負け（ほとんど起きない）。同じ局面（手番も同じ）が3回出たら引き分け。MAX_PLY 手に達しても引き分け
 */

export const N = 8;
export const CELLS = N * N;
export const MAX_PLY = 240;

export const EMPTY = 0;
export const FIRST = 1;          // 先手（黒）
export const SECOND = 2;         // 後手（白）
export const SIDE_NAME = { 1: '先手（黒）', 2: '後手（白）' };
export const COLOR_NAME = { 1: '黒', 2: '白' };

export const sideOfSeat = (seat, firstSeat = 0) => (seat === firstSeat ? FIRST : SECOND);
export const otherSide = (side) => 3 - side;

export const rowOf = (sq) => (sq >> 3);
export const colOf = (sq) => (sq & 7);
export const cellOf = (row, col) => row * N + col;

// 8方向（上・下・左・右・左上・右上・左下・右下）。軸：0 縦・1 横・2 左上〜右下・3 右上〜左下（方向の番号と軸の対応は DIR_AXIS）
export const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
export const DIR_AXIS = [0, 0, 1, 1, 2, 3, 3, 2];

// 始めの並び。scrambled（スクランブルドエッグ）は、同じ24マスを、外周をひと回りするとおりに黒と白が交互に並ぶ置き方にする
export function startBoard(scrambled = false) {
    const b = Array(CELLS).fill(EMPTY);
    for (let i = 1; i < N - 1; i++) {
        const odd = i % 2 === 1;
        b[cellOf(0, i)] = scrambled ? (odd ? SECOND : FIRST) : FIRST;
        b[cellOf(N - 1, i)] = scrambled ? (odd ? FIRST : SECOND) : FIRST;
        b[cellOf(i, 0)] = scrambled ? (odd ? FIRST : SECOND) : SECOND;
        b[cellOf(i, N - 1)] = scrambled ? (odd ? SECOND : FIRST) : SECOND;
    }
    return b;
}

// マスの呼び名（筋は左から a〜h、段は下から 1〜8。チェスと同じ）
export const coordName = (sq) => `${'abcdefgh'[colOf(sq)]}${N - rowOf(sq)}`;

// マス sq を通る、軸 axis の一直線の上にある駒の総数
export function lineCount(board, sq, axis) {
    const [dr, dc] = DIRS[axis * 2];
    const r0 = rowOf(sq);
    const c0 = colOf(sq);
    let n = 0;
    for (const sign of [1, -1]) {
        let r = r0 + (sign === 1 ? 0 : -dr);
        let c = c0 + (sign === 1 ? 0 : -dc);
        const sr = dr * sign;
        const sc = dc * sign;
        while (r >= 0 && r < N && c >= 0 && c < N) {
            if (board[cellOf(r, c)] !== EMPTY) n++;
            r += sr;
            c += sc;
        }
    }
    return n;
}

// 駒 from の動き先（マスの並び）。取れる手（相手の駒のあるマス）も含む
export function destinationsFrom(board, from) {
    const side = board[from];
    const list = [];
    if (!side) return list;
    const r0 = rowOf(from);
    const c0 = colOf(from);
    for (let d = 0; d < 8; d++) {
        const [dr, dc] = DIRS[d];
        const dist = lineCount(board, from, DIR_AXIS[d]);
        let ok = true;
        let r = r0;
        let c = c0;
        for (let step = 1; step <= dist; step++) {
            r += dr;
            c += dc;
            if (r < 0 || r >= N || c < 0 || c >= N) { ok = false; break; }
            const v = board[cellOf(r, c)];
            if (step < dist) {
                if (v !== EMPTY && v !== side) { ok = false; break; }   // 相手の駒は飛び越せない
            } else if (v === side) ok = false;                          // 止まるマスに自分の駒
        }
        if (ok) list.push(cellOf(r, c));
    }
    return list;
}

// side の動けるすべての手 [{ from, to, capture（相手の駒を取るなら 1） }]
export function legalMoves(board, side) {
    const list = [];
    for (let from = 0; from < board.length; from++) {
        if (board[from] !== side) continue;
        for (const to of destinationsFrom(board, from)) list.push({ from, to, capture: board[to] ? 1 : 0 });
    }
    return list;
}

export function movesFrom(board, side, from) {
    if (board[from] !== side) return [];
    return destinationsFrom(board, from).map(to => ({ from, to, capture: board[to] ? 1 : 0 }));
}

// 盤上の駒の数 { 1: 先手, 2: 後手 }
export function countPieces(board) {
    const counts = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) counts[v]++; });
    return counts;
}

// 動かした後の盤（新しい配列）と、取った駒の有無
export function boardAfter(board, from, to) {
    const next = [...board];
    const taken = board[to] ? [to] : [];
    next[to] = next[from];
    next[from] = EMPTY;
    return { board: next, taken };
}

// side の駒のつながり：連結した塊ごとのマスの並び（大きい順）
export function groupsOf(board, side) {
    const seen = new Set();
    const groups = [];
    for (let start = 0; start < board.length; start++) {
        if (board[start] !== side || seen.has(start)) continue;
        const group = [];
        const stack = [start];
        seen.add(start);
        while (stack.length) {
            const sq = stack.pop();
            group.push(sq);
            const r0 = rowOf(sq);
            const c0 = colOf(sq);
            for (const [dr, dc] of DIRS) {
                const r = r0 + dr;
                const c = c0 + dc;
                if (r < 0 || r >= N || c < 0 || c >= N) continue;
                const to = cellOf(r, c);
                if (board[to] === side && !seen.has(to)) {
                    seen.add(to);
                    stack.push(to);
                }
            }
        }
        groups.push(group);
    }
    return groups.sort((a, b) => b.length - a.length);
}

// side の駒がすべて1つに連結しているか（駒が0なら false）
export function isConnected(board, side) {
    const groups = groupsOf(board, side);
    return groups.length === 1;
}

// 局面の印（盤と手番から作る32ビットの整数。同じ局面かの判定に使う）
const ZOBRIST = (() => {
    const table = [];
    let s = 0x2545F491;
    for (let i = 0; i < CELLS * 3 + 2; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        table.push(s ^ Math.imul(s >>> 15, 0x2c1b3c6d));
    }
    return table;
})();

export function positionHash(board, side) {
    let h = ZOBRIST[CELLS * 3 + (side === FIRST ? 0 : 1)];
    for (let i = 0; i < board.length; i++) {
        const v = board[i];
        if (v) h ^= ZOBRIST[i * 3 + v];
    }
    return h >>> 0;
}
