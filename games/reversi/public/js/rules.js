/**
 * 盤と石の返し方（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は n×n（n は 6・8・10。既定は 8）。マスの番号は r*n+c（r は上から、c は左から）。棋譜の名前は列 a〜・行 1〜（a1 が左上）
 * 盤の大きさ n は、盤の長さから決める（関数に大きさを渡さなくてよい）
 * 石：0 空き／1 黒／2 白。黒が先手。黒の席は blackSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 * 最初の配置は標準の向き：真ん中の4マスで、黒が右上と左下、白が左上と右下（8×8 なら黒が e4・d5、白が d4・e5）
 */

export const SIZES = [6, 8, 10];
export const SIZE = 8;     // 既定
export const CELLS = 64;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
export const HOLE = 3;            // 穴（置けない。はさむ並びもそこで切れる）
export const colorOf = (seat, blackSeat = 0) => (seat === blackSeat ? BLACK : WHITE);
export const other = (color) => 3 - color;

// 穴の数（盤の大きさごと）
export const HOLE_COUNT = { 6: 2, 8: 4, 10: 8 };

const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

// 六角の盤（options.hex。一辺5・61マス）は、9×9 の外側20マスを穴にして持つ。9×9 の盤は六角だけなので、盤の長さで見分ける
// マスの隣は、左右と、(-1,-1)・(-1,0)・(1,0)・(1,1) の6方向
export const HEX_SIZE = 9;
const HEX_DIRS = [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, 0], [1, 1]];
export const inHex = (r, c) => Math.abs(r - c) <= 4;
export const HEX_CORNERS = [[0, 0], [0, 4], [4, 0], [4, 8], [8, 4], [8, 8]].map(([r, c]) => r * HEX_SIZE + c);
// 盤の角（返されないマス）
export const cornersOfBoard = (board) => {
    const n = sizeOf(board);
    return n === HEX_SIZE ? HEX_CORNERS : [0, n - 1, n * (n - 1), n * n - 1];
};

// 重力（options.gravity）：石は列の一番下の空きにだけ置ける（下が盤の外か、石があるマス）
export const lands = (board, sq) => board[sq] === EMPTY && (sq + sizeOf(board) >= board.length || board[sq + sizeOf(board)] !== EMPTY);

export const sizeOf = (board) => Math.round(Math.sqrt(board.length));
export const sqName = (sq, size = SIZE) => `${'abcdefghij'[sq % size]}${Math.floor(sq / size) + 1}`;
export const sqOf = (name, size = SIZE) => (Number(name.slice(1)) - 1) * size + (name.charCodeAt(0) - 97);

export function initialBoard(size = SIZE) {
    const board = Array(size * size).fill(EMPTY);
    const h = size / 2;
    board[(h - 1) * size + h - 1] = WHITE;
    board[(h - 1) * size + h] = BLACK;
    board[h * size + h - 1] = BLACK;
    board[h * size + h] = WHITE;
    return board;
}

// color が sq に置いたときに返る石（8方向）。置けないなら空の配列
export function flipsFor(board, sq, color) {
    if (board[sq] !== EMPTY) return [];
    const size = sizeOf(board);
    const r0 = Math.floor(sq / size);
    const c0 = sq % size;
    const opp = other(color);
    const flips = [];
    for (const [dr, dc] of size === HEX_SIZE ? HEX_DIRS : DIRS) {
        const line = [];
        let r = r0 + dr;
        let c = c0 + dc;
        while (r >= 0 && r < size && c >= 0 && c < size && board[r * size + c] === opp) {
            line.push(r * size + c);
            r += dr;
            c += dc;
        }
        // 返されない石（色+4。special.js）は、下の2ビットが色。穴（3）はどちらの色でもない
        if (line.length && r >= 0 && r < size && c >= 0 && c < size && (board[r * size + c] & 3) === color) flips.push(...line);
    }
    return flips;
}

// 六角の最初の盤：真ん中は空けて、まわりの6マスに黒と白を交互に置く
export function hexBoard() {
    const board = Array.from({ length: HEX_SIZE * HEX_SIZE }, (_, sq) => (inHex(Math.floor(sq / HEX_SIZE), sq % HEX_SIZE) ? EMPTY : HOLE));
    [[-1, -1], [-1, 0], [0, 1], [1, 1], [1, 0], [0, -1]].forEach(([dr, dc], i) => { board[(4 + dr) * HEX_SIZE + 4 + dc] = i % 2 ? WHITE : BLACK; });
    return board;
}

// 重力の最初の盤：いちばん下の段を黒と白の交互で埋め、その上の真ん中に黒と白を1つずつ置く
// （真ん中の4つだけから始めると、置ける列がすぐなくなって、盤の3分の1が空いたまま終わる）
export function gravityBoard(size = SIZE) {
    const board = Array(size * size).fill(EMPTY);
    for (let c = 0; c < size; c++) board[(size - 1) * size + c] = c % 2 ? WHITE : BLACK;
    const h = size / 2;
    board[(size - 2) * size + h - 1] = BLACK;
    board[(size - 2) * size + h] = WHITE;
    return board;
}

export function legalMoves(board, color, gravity = false) {
    const list = [];
    for (let sq = 0; sq < board.length; sq++) if ((!gravity || lands(board, sq)) && flipsFor(board, sq, color).length) list.push(sq);
    return list;
}

// 置いたあとの盤（もとの盤は変えない）と返った石
export function applyMove(board, sq, color) {
    const flips = flipsFor(board, sq, color);
    const next = [...board];
    next[sq] = color;
    flips.forEach(f => { next[f] = color; });
    return { board: next, flips };
}

export function countStones(board) {
    let black = 0;
    let white = 0;
    board.forEach(s => {
        if ((s & 3) === BLACK && s !== HOLE) black++;
        else if ((s & 3) === WHITE && s !== HOLE) white++;
    });
    return { black, white, empty: board.filter(s => s === EMPTY).length };
}

// ---- 穴あきと、最初の配置のランダム（どちらも対局のシードから決める） ----

// 真ん中の 4×4 のマス
function centerCells(size) {
    const from = size / 2 - 2;
    return Array.from({ length: 16 }, (_, i) => (from + Math.floor(i / 4)) * size + from + (i % 4));
}

// 4つの石が、縦・横・斜めの隣どうしでひとかたまりか
function connected(cells, size) {
    const near = (a, b) => Math.abs(Math.floor(a / size) - Math.floor(b / size)) <= 1 && Math.abs((a % size) - (b % size)) <= 1;
    const reach = [cells[0]];
    for (let i = 0; i < reach.length; i++) for (const sq of cells) if (!reach.includes(sq) && near(reach[i], sq)) reach.push(sq);
    return reach.length === cells.length;
}

// 最初の4石（黒2・白2）を、真ん中の 4×4 に置いた盤
// ひとかたまりで、黒にも白にも置けるマスが4つ以上ある形だけにする（離れた形や手の少ない形は、数手で打てなくなって終わりやすい）
export function randomInitialBoard(size, random) {
    const cells = centerCells(size);
    for (;;) {
        const stones = [];
        while (stones.length < 4) {
            const sq = cells[Math.floor(random() * cells.length)];
            if (!stones.includes(sq)) stones.push(sq);
        }
        if (!connected(stones, size)) continue;
        const board = Array(size * size).fill(EMPTY);
        stones.forEach((sq, i) => { board[sq] = i < 2 ? BLACK : WHITE; });
        if (legalMoves(board, BLACK).length >= 4 && legalMoves(board, WHITE).length >= 4) return board;
    }
}

// 穴を、点対称の2つずつ開ける（真ん中の 4×4 は避ける。黒にも白にも置けるマスが残る形だけ）
export function withHoles(board, random) {
    const size = sizeOf(board);
    const center = new Set(centerCells(size));
    for (;;) {
        const next = [...board];
        for (let n = 0; n < HOLE_COUNT[size];) {
            const sq = Math.floor(random() * size * size);
            if (next[sq] !== EMPTY || center.has(sq)) continue;
            next[sq] = HOLE;
            next[size * size - 1 - sq] = HOLE;
            n += 2;
        }
        if (legalMoves(next, BLACK).length && legalMoves(next, WHITE).length) return next;
    }
}
