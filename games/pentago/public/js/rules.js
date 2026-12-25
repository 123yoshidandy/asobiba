/**
 * 盤と、5つ並びの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 4人の盤（xl）は 9×9 で、小盤が9つ、色は4つ（1 黒・2 白・3 赤・4 青）。関数は盤の長さで大きさを見分ける
 * 盤は 6×6。3×3 の小盤が4つ（0 左上・1 右上・2 左下・3 右下）。マスの番号は r*6+c（r は上から 0〜5、c は左から 0〜5）
 * 石：0 空き／1 黒（先手）／2 白。1手は「空きマスに石を置く」→「小盤を1つ選んで、90度（時計回り cw か 反時計回り ccw）回す」の2段
 * 縦・横・斜めに5つ以上並べば勝ち。判定は、回したあとの盤で行う（置いただけで5つ並んでも、回して崩れたら勝ちではない）
 */

export const SIZE = 6;
export const CELLS = SIZE * SIZE;
export const QUAD = 3;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
export const RED = 3;
export const BLUE = 4;
export const XL_SIZE = 9;
export const XL_CELLS = XL_SIZE * XL_SIZE;
export const XL_PLAYERS = 4;
export const sizeOf = (board) => (board.length === XL_CELLS ? XL_SIZE : SIZE);
// 色ごとのビット（黒1・白2・赤4・青8）
export const colorBit = (color) => 1 << (color - 1);
export const DIRS = ['cw', 'ccw'];
export const other = (color) => 3 - color;
// 黒の席から順に、黒・白（4人の盤は、続けて赤・青）
export const colorOf = (seat, firstSeat = 0, players = 2) => (seat - firstSeat + players) % players + 1;

export const rowOf = (sq) => Math.floor(sq / SIZE);
export const colOf = (sq) => sq % SIZE;
export const cellOf = (row, col) => row * SIZE + col;
export const quadOf = (sq) => Math.floor(rowOf(sq) / QUAD) * 2 + Math.floor(colOf(sq) / QUAD);

export const QUAD_NAMES = ['左上', '右上', '左下', '右下'];
export const XL_QUAD_NAMES = ['左上', '上', '右上', '左', '中央', '右', '左下', '下', '右下'];
export const quadNames = (size) => (size === XL_SIZE ? XL_QUAD_NAMES : QUAD_NAMES);
export const DIR_NAMES = { cw: '時計回り', ccw: '反時計回り' };

// 小盤 q に含まれる9マスの番号（左上から右へ、下へ）
const quadCellsFor = (size) => {
    const per = size / QUAD;   // 横に並ぶ小盤の数
    return Array.from({ length: per * per }, (_, q) => {
        const r0 = Math.floor(q / per) * QUAD;
        const c0 = (q % per) * QUAD;
        const list = [];
        for (let r = 0; r < QUAD; r++) for (let c = 0; c < QUAD; c++) list.push((r0 + r) * size + c0 + c);
        return list;
    });
};
export const QUAD_CELLS = quadCellsFor(SIZE);
export const XL_QUAD_CELLS = quadCellsFor(XL_SIZE);
export const quadCells = (size) => (size === XL_SIZE ? XL_QUAD_CELLS : QUAD_CELLS);

// 回したあとの小盤の、局所の位置 j（0〜8）に来る石は、回す前のどの位置にあったか
// 時計回り：新しい (r', c') には、元の (2-c', r') の石が来る。反時計回り：新しい (r', c') には、元の (c', 2-r') の石が来る
export const SOURCE = {
    cw: Array.from({ length: 9 }, (_, j) => (QUAD - 1 - (j % QUAD)) * QUAD + Math.floor(j / QUAD)),
    ccw: Array.from({ length: 9 }, (_, j) => (j % QUAD) * QUAD + (QUAD - 1 - Math.floor(j / QUAD)))
};

export const emptyBoard = (size = SIZE) => Array(size * size).fill(EMPTY);

// 小盤を回した盤を新しく返す（引数の盤は変えない）
export function rotated(board, quad, dir) {
    const next = Array.from(board);
    const cells = quadCells(sizeOf(board))[quad];
    const src = SOURCE[dir];
    for (let j = 0; j < 9; j++) next[cells[j]] = board[cells[src[j]]];
    return next;
}

// 逆向き
export const inverseDir = (dir) => (dir === 'cw' ? 'ccw' : 'cw');

// マス sq の石が、小盤 quad を dir に回したあとに移るマス（別の小盤のマスは動かない）
export function movedTo(sq, quad, dir, size = SIZE) {
    const cells = quadCells(size)[quad];
    const j = cells.indexOf(sq);
    if (j < 0) return sq;
    return cells[SOURCE[dir].indexOf(j)];
}

// 5つ並びの窓（長さ5の連続した並び）：6×6 は横12・縦12・斜め8 の32本。6つ並びは、窓2本が重なって数えられる
const linesFor = (size) => {
    const lines = [];
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            for (const [dr, dc] of dirs) {
                const er = r + dr * 4;
                const ec = c + dc * 4;
                if (er < 0 || er >= size || ec < 0 || ec >= size) continue;
                lines.push(Array.from({ length: 5 }, (_, k) => (r + dr * k) * size + c + dc * k));
            }
        }
    }
    return lines;
};
export const LINES = linesFor(SIZE);
export const XL_LINES = linesFor(XL_SIZE);
export const linesOf = (size) => (size === XL_SIZE ? XL_LINES : LINES);

// 5つ以上並んでいる色の印（colorBit の和。黒と白の両方なら 3）
export function fiveMask(board) {
    let mask = 0;
    for (const line of linesOf(sizeOf(board))) {
        const v = board[line[0]];
        if (v && board[line[1]] === v && board[line[2]] === v && board[line[3]] === v && board[line[4]] === v) mask |= colorBit(v);
    }
    return mask;
}

// 5つ以上並んでいるマス（光らせる印用）。[{ color, cells }]。重なる窓は1つにまとめる
export function fiveLines(board) {
    const found = [];
    for (const line of linesOf(sizeOf(board))) {
        const v = board[line[0]];
        if (v && line.every(sq => board[sq] === v)) found.push({ color: v, cells: line });
    }
    const merged = [];
    for (const item of found) {
        const hit = merged.find(m => m.color === item.color && m.cells.some(sq => item.cells.includes(sq)));
        if (hit) hit.cells = [...new Set([...hit.cells, ...item.cells])].sort((a, b) => a - b);
        else merged.push({ color: item.color, cells: [...item.cells] });
    }
    return merged;
}

export const isEmptyAt = (board, sq) => Number.isInteger(sq) && sq >= 0 && sq < board.length && board[sq] === EMPTY;

export function legalMoves(board) {
    const list = [];
    for (let sq = 0; sq < board.length; sq++) if (board[sq] === EMPTY) list.push(sq);
    return list;
}

export function countStones(board) {
    const n = [0, 0, 0, 0, 0];
    board.forEach(s => { n[s]++; });
    const [empty, black, white, red, blue] = n;
    return board.length === XL_CELLS ? { black, white, red, blue, empty } : { black, white, empty };
}

// 次に打つ色（黒と白の石の数が同じなら黒）
export const colorToMove = (board) => {
    const { black, white } = countStones(board);
    return black === white ? BLACK : WHITE;
};

// 「B3」のような呼び名（列は A〜F、行は 1〜6。4人の盤は A〜I、1〜9）
export const coordName = (sq, size = SIZE) => `${'ABCDEFGHI'[sq % size]}${Math.floor(sq / size) + 1}`;
