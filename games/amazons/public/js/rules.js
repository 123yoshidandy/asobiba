/**
 * 盤・女王の動き・矢の判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は n×n（n は 8 か 10）。マスの番号は r*n+c（r は上から、c は左から）。盤の中身：0 空き／1 朱の女王（先手）／2 白の女王／3 矢（落ちたマス）
 * 1手は「自分の女王を1つ、チェスの女王のように縦・横・斜めに、ほかの駒や矢を飛び越さずに好きなだけ動かす」→「動いた先から、同じように矢を1本撃つ」の2段
 * 矢が落ちたマスは、その後ずっと通れず、止まれない。駒の取り合いはない。手番で動かせる女王がない側が負け
 */

export const SIZES = [8, 10];
export const DEFAULT_SIZE = 10;
export const EMPTY = 0;
export const RED = 1;
export const WHITE = 2;
export const ARROW = 3;
export const other = (color) => 3 - color;
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? RED : WHITE);
export const COLOR_NAME = { 1: '朱', 2: '白' };

export const normalizeSize = (size) => (SIZES.includes(Number(size)) ? Number(size) : DEFAULT_SIZE);

export const rowOf = (sq, n) => Math.floor(sq / n);
export const colOf = (sq, n) => sq % n;
export const cellOf = (row, col, n) => row * n + col;

// 8方向（縦・横・斜め）
export const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];

// マスの名前：列は左から a・b・c…、段は下から 1・2・3…（チェスと同じ。10×10 なら a1〜j10）
export const coordName = (sq, n) => `${String.fromCharCode(97 + colOf(sq, n))}${n - rowOf(sq, n)}`;

export const emptyBoard = (n = DEFAULT_SIZE) => Array(n * n).fill(EMPTY);

// 女王の最初の並び。端から数えて t=floor(n*0.3) の列・段に置く（10×10 は d・g の列と 4 段目、8×8 は c・f の列と 3 段目）
export function startQueens(n) {
    const t = Math.floor(n * 0.3);
    const last = n - 1;
    const squares = (row0, row1) => [cellOf(row0, t, n), cellOf(row0, last - t, n), cellOf(row1, 0, n), cellOf(row1, last, n)];
    return { [RED]: squares(last, last - t), [WHITE]: squares(0, t) };
}

export function initialBoard(n = DEFAULT_SIZE) {
    const board = emptyBoard(n);
    const queens = startQueens(n);
    queens[RED].forEach(sq => { board[sq] = RED; });
    queens[WHITE].forEach(sq => { board[sq] = WHITE; });
    return board;
}

// マス sq から縦・横・斜めに、ほかの駒や矢に当たるまで進める空きマス（女王の動き先、矢の飛ぶ先）
export function slideTargets(board, n, sq) {
    const r0 = rowOf(sq, n);
    const c0 = colOf(sq, n);
    const list = [];
    for (const [dr, dc] of DIRS) {
        let r = r0 + dr;
        let c = c0 + dc;
        while (r >= 0 && r < n && c >= 0 && c < n && board[r * n + c] === EMPTY) {
            list.push(r * n + c);
            r += dr;
            c += dc;
        }
    }
    return list;
}

// その色の女王のマス
export function queensOf(board, color) {
    const list = [];
    board.forEach((v, sq) => { if (v === color) list.push(sq); });
    return list;
}

// 女王 from を to へ動かした盤（引数の盤は変えない）。矢はまだ撃たない
export function movedBoard(board, from, to) {
    const next = Array.from(board);
    next[to] = next[from];
    next[from] = EMPTY;
    return next;
}

// 動いてから撃てる矢の先（動く前の from は空きになるので、矢はそこにも落とせる）
export const arrowTargets = (board, n, from, to) => slideTargets(movedBoard(board, from, to), n, to);

// 1手（from → to、矢を arrow へ）が正しいか。正しくなければ理由を返す（正しければ null）
export function moveError(board, n, color, from, to, arrow) {
    const inRange = (sq) => Number.isInteger(sq) && sq >= 0 && sq < n * n;
    if (![from, to, arrow].every(inRange)) return 'マスが正しくありません';
    if (board[from] !== color) return 'そこには、あなたの女王がいません';
    if (!slideTargets(board, n, from).includes(to)) return 'その女王は、そのマスへ動かせません';
    if (!arrowTargets(board, n, from, to).includes(arrow)) return 'そのマスへは、矢が届きません';
    return null;
}

// 1手を指した盤を新しく返す（正しい手だけを渡す）
export function played(board, from, to, arrow) {
    const next = movedBoard(board, from, to);
    next[arrow] = ARROW;
    return next;
}

// その色に、動かせる女王がまだあるか（動かせるなら、必ず矢も撃てる：動いてきた道の逆向きへ撃てるため）
export function hasMove(board, n, color) {
    return queensOf(board, color).some(sq => slideTargets(board, n, sq).length > 0);
}

// 動かせる女王（動き先がある女王）のマス
export const movableQueens = (board, n, color) => queensOf(board, color).filter(sq => slideTargets(board, n, sq).length > 0);

// すべての手 { from, to, arrow }（テスト・説明用。CPU は engine.js で絞って使う）
export function legalMoves(board, n, color) {
    const moves = [];
    for (const from of queensOf(board, color)) {
        for (const to of slideTargets(board, n, from)) {
            for (const arrow of arrowTargets(board, n, from, to)) moves.push({ from, to, arrow });
        }
    }
    return moves;
}

export const countArrows = (board) => board.filter(v => v === ARROW).length;
export const countEmpty = (board) => board.filter(v => v === EMPTY).length;
