/**
 * 盤と、5つ並びの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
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
export const DIRS = ['cw', 'ccw'];
export const other = (color) => 3 - color;
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? BLACK : WHITE);

export const rowOf = (sq) => Math.floor(sq / SIZE);
export const colOf = (sq) => sq % SIZE;
export const cellOf = (row, col) => row * SIZE + col;
export const quadOf = (sq) => Math.floor(rowOf(sq) / QUAD) * 2 + Math.floor(colOf(sq) / QUAD);

export const QUAD_NAMES = ['左上', '右上', '左下', '右下'];
export const DIR_NAMES = { cw: '時計回り', ccw: '反時計回り' };

// 小盤 q に含まれる9マスの番号（左上から右へ、下へ）
export const QUAD_CELLS = [0, 1, 2, 3].map(q => {
    const r0 = Math.floor(q / 2) * QUAD;
    const c0 = (q % 2) * QUAD;
    const list = [];
    for (let r = 0; r < QUAD; r++) for (let c = 0; c < QUAD; c++) list.push(cellOf(r0 + r, c0 + c));
    return list;
});

// 回したあとの小盤の、局所の位置 j（0〜8）に来る石は、回す前のどの位置にあったか
// 時計回り：新しい (r', c') には、元の (2-c', r') の石が来る。反時計回り：新しい (r', c') には、元の (c', 2-r') の石が来る
export const SOURCE = {
    cw: Array.from({ length: 9 }, (_, j) => (QUAD - 1 - (j % QUAD)) * QUAD + Math.floor(j / QUAD)),
    ccw: Array.from({ length: 9 }, (_, j) => (j % QUAD) * QUAD + (QUAD - 1 - Math.floor(j / QUAD)))
};

export const emptyBoard = () => Array(CELLS).fill(EMPTY);

// 小盤を回した盤を新しく返す（引数の盤は変えない）
export function rotated(board, quad, dir) {
    const next = Array.from(board);
    const cells = QUAD_CELLS[quad];
    const src = SOURCE[dir];
    for (let j = 0; j < 9; j++) next[cells[j]] = board[cells[src[j]]];
    return next;
}

// 逆向き
export const inverseDir = (dir) => (dir === 'cw' ? 'ccw' : 'cw');

// マス sq の石が、小盤 quad を dir に回したあとに移るマス（別の小盤のマスは動かない）
export function movedTo(sq, quad, dir) {
    if (quadOf(sq) !== quad) return sq;
    const cells = QUAD_CELLS[quad];
    const j = cells.indexOf(sq);
    return cells[SOURCE[dir].indexOf(j)];
}

// 5つ並びの窓（長さ5の連続した並び）：横12・縦12・斜め8 の32本。6つ並びは、窓2本が重なって数えられる
export const LINES = (() => {
    const lines = [];
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            for (const [dr, dc] of dirs) {
                const er = r + dr * 4;
                const ec = c + dc * 4;
                if (er < 0 || er >= SIZE || ec < 0 || ec >= SIZE) continue;
                lines.push(Array.from({ length: 5 }, (_, k) => cellOf(r + dr * k, c + dc * k)));
            }
        }
    }
    return lines;
})();

// 5つ以上並んでいる色の印（1 黒・2 白のビット。両方なら 3）
export function fiveMask(board) {
    let mask = 0;
    for (const line of LINES) {
        const v = board[line[0]];
        if (v && board[line[1]] === v && board[line[2]] === v && board[line[3]] === v && board[line[4]] === v) mask |= v;
    }
    return mask;
}

// 5つ以上並んでいるマス（光らせる印用）。[{ color, cells }]。重なる窓は1つにまとめる
export function fiveLines(board) {
    const found = [];
    for (const line of LINES) {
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

export const isEmptyAt = (board, sq) => Number.isInteger(sq) && sq >= 0 && sq < CELLS && board[sq] === EMPTY;

export function legalMoves(board) {
    const list = [];
    for (let sq = 0; sq < CELLS; sq++) if (board[sq] === EMPTY) list.push(sq);
    return list;
}

export function countStones(board) {
    let black = 0;
    let white = 0;
    board.forEach(s => {
        if (s === BLACK) black++;
        else if (s === WHITE) white++;
    });
    return { black, white, empty: CELLS - black - white };
}

// 次に打つ色（黒と白の石の数が同じなら黒）
export const colorToMove = (board) => {
    const { black, white } = countStones(board);
    return black === white ? BLACK : WHITE;
};

// 「B3」のような呼び名（列は A〜F、行は 1〜6）
export const coordName = (sq) => `${'ABCDEF'[colOf(sq)]}${rowOf(sq) + 1}`;
