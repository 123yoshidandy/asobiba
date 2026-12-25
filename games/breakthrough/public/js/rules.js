/**
 * 盤と、駒の動きの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は n×n（n は 6 か 8）。マスの番号は r*n+c（r は上から 0〜n-1、c は左から 0〜n-1）
 * 駒：0 空き／1 橙／2 紫。橙は下の2列から始めて上（r が減る向き）へ、紫は上の2列から始めて下（r が増える向き）へ進む。橙が先手
 * 橙の席は orangeSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 動き：前か斜め前に1マス。前は空いているときだけ。斜め前は、空きか相手の駒（取る）。後ろや横には動けない
* 桂馬跳び（ナイトスルー。knight）：駒の動きを、前向きの桂馬跳び（前2横1・前1横2）に差し替える。間の駒は跳び越え、相手の駒があれば取れる
 * 勝ち：相手の最奥の列（橙は r=0、紫は r=n-1）に駒を届けた方。相手の駒が全部なくなったときも勝ち。引き分けはない
 */

export const SIZES = [6, 8];
export const DEFAULT_SIZE = 8;
export const EMPTY = 0;
export const ORANGE = 1;
export const VIOLET = 2;

export const normalizeSize = (size) => (SIZES.includes(Number(size)) ? Number(size) : DEFAULT_SIZE);
export const colorOf = (seat, orangeSeat = 0) => (seat === orangeSeat ? ORANGE : VIOLET);
export const other = (color) => 3 - color;

// 色の進む向き（行の増減）と、目指す列
export const rowStep = (color) => (color === ORANGE ? -1 : 1);
export const goalRow = (color, n) => (color === ORANGE ? 0 : n - 1);

export const rowOf = (sq, n) => Math.floor(sq / n);
export const colOf = (sq, n) => sq % n;
export const cellOf = (row, col, n) => row * n + col;

export function startBoard(n) {
    const board = Array(n * n).fill(EMPTY);
    for (let c = 0; c < n; c++) {
        board[cellOf(0, c, n)] = VIOLET;
        board[cellOf(1, c, n)] = VIOLET;
        board[cellOf(n - 2, c, n)] = ORANGE;
        board[cellOf(n - 1, c, n)] = ORANGE;
    }
    return board;
}

// 「C2」のような呼び名（列は A〜、行は橙の側の端を 1 とする）
export const coordName = (sq, n) => `${'ABCDEFGH'[colOf(sq, n)]}${n - rowOf(sq, n)}`;

// 桂馬跳びの（前へ進む行の数, 横の列の数）
export const KNIGHT_STEPS = [[1, -2], [1, 2], [2, -1], [2, 1]];

// 駒 sq（color の駒）が動ける先。[{ from, to, capture }]
export function movesFrom(board, n, color, sq, knight = false) {
    const list = [];
    if (board[sq] !== color) return list;
    if (knight) {
        for (const [dr, dc] of KNIGHT_STEPS) {
            const row = rowOf(sq, n) + rowStep(color) * dr;
            const col = colOf(sq, n) + dc;
            if (row < 0 || row >= n || col < 0 || col >= n) continue;
            const to = cellOf(row, col, n);
            if (board[to] !== color) list.push({ from: sq, to, capture: board[to] !== EMPTY });
        }
        return list;
    }
    const r = rowOf(sq, n) + rowStep(color);
    if (r < 0 || r >= n) return list;
    const c = colOf(sq, n);
    for (const dc of [-1, 0, 1]) {
        const cc = c + dc;
        if (cc < 0 || cc >= n) continue;
        const to = cellOf(r, cc, n);
        const target = board[to];
        if (dc === 0) {
            if (target === EMPTY) list.push({ from: sq, to, capture: false });
        } else if (target === EMPTY) list.push({ from: sq, to, capture: false });
        else if (target === other(color)) list.push({ from: sq, to, capture: true });
    }
    return list;
}

export function legalMoves(board, n, color, knight = false) {
    const list = [];
    for (let sq = 0; sq < board.length; sq++) if (board[sq] === color) list.push(...movesFrom(board, n, color, sq, knight));
    return list;
}

export function countPieces(board) {
    let orange = 0;
    let violet = 0;
    board.forEach(s => {
        if (s === ORANGE) orange++;
        else if (s === VIOLET) violet++;
    });
    return { orange, violet };
}

// 最奥の列に届いている駒のマス（color の駒。なければ -1）
export function reachedGoal(board, n, color) {
    const row = goalRow(color, n);
    for (let c = 0; c < n; c++) if (board[cellOf(row, c, n)] === color) return cellOf(row, c, n);
    return -1;
}

// 勝った色（まだなら null）。{ color, reason: 'goal' | 'wiped', sq }
export function winnerOf(board, n) {
    for (const color of [ORANGE, VIOLET]) {
        const sq = reachedGoal(board, n, color);
        if (sq >= 0) return { color, reason: 'goal', sq };
    }
    const { orange, violet } = countPieces(board);
    if (orange === 0) return { color: VIOLET, reason: 'wiped', sq: -1 };
    if (violet === 0) return { color: ORANGE, reason: 'wiped', sq: -1 };
    return null;
}
