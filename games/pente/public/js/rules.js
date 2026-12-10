/**
 * 盤と、並び・挟みの判定（DOM に依存しない。ゲーム・画面・テスト・CPU で共通に使う）
 *
 * 盤は 19×19 の交点。マスの番号は r*19+c（r は上から 0〜18、c は左から 0〜18）。中央は (9, 9) = 180
 * 石：0 空き／1 黒（先手）／2 白（後手）。黒の席は blackSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * ルール
 * - 自分の石を縦・横・斜めに5つ以上並べたら勝ち（6つ以上でもよい）
 * - 挟んで取る：自分の石で、相手の石がちょうど2つ並んでいるところを両側から挟むと、その2つを盤から取れる（取る側が置いた石が、挟む一方の端）
 *   3つ以上並んでいるものは取れない。自分から挟まれる位置に置いても取られない
 * - 取った石が5組（10個）になったら勝ち
 * - 先手の有利を抑える制限（restrict = 'tournament'）：先手の1手目は中央。先手の2手目（全体の3手目）は、中央から縦横に3マス以上離れたところ
 */

export const SIZE = 19;
export const CELLS = SIZE * SIZE;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
export const CENTER = (SIZE >> 1) * SIZE + (SIZE >> 1);
export const WIN_PAIRS = 5;       // 取った組がこれだけになったら勝ち
export const WIN_LINE = 5;        // この数以上並んだら勝ち
export const TOURNAMENT_DIST = 3; // 制限ルールで、先手の2手目が中央から離れる距離（縦か横の差の大きい方）

export const colorOf = (seat, blackSeat = 0) => (seat === blackSeat ? BLACK : WHITE);
export const other = (color) => 3 - color;

export const rowOf = (sq) => Math.floor(sq / SIZE);
export const colOf = (sq) => sq % SIZE;
export const cellOf = (row, col) => row * SIZE + col;
export const inBoard = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE;

// 4本の線の向き（行・列の差）：横・縦・右下がり・右上がり
export const LINES = [[0, 1], [1, 0], [1, 1], [1, -1]];
// 8つの向き
export const DIRS = [...LINES, ...LINES.map(([dr, dc]) => [-dr, -dc])];

export const emptyBoard = () => Array(CELLS).fill(EMPTY);

// 「K10」のような呼び名（列は I を飛ばして A〜T、行は下から 1〜19。碁盤と同じ）
const COLS = 'ABCDEFGHJKLMNOPQRST';
export const coordName = (sq) => `${COLS[colOf(sq)]}${SIZE - rowOf(sq)}`;
export const colLabel = (c) => COLS[c];
export const rowLabel = (r) => String(SIZE - r);

export const isEmptyAt = (board, sq) => Number.isInteger(sq) && sq >= 0 && sq < CELLS && board[sq] === EMPTY;

// 中央からの遠さ（縦と横の差の大きい方）
export const centerDist = (sq) => Math.max(Math.abs(rowOf(sq) - (SIZE >> 1)), Math.abs(colOf(sq) - (SIZE >> 1)));

// 制限ルール（'tournament'）のもとで、ply 手目（0 始まり。置いた手の数）に sq へ置いてよいか
export function allowedByRestrict(restrict, ply, sq) {
    if (restrict !== 'tournament') return true;
    if (ply === 0) return sq === CENTER;
    if (ply === 2) return centerDist(sq) >= TOURNAMENT_DIST;
    return true;
}

export function legalMoves(board, ply = 0, restrict = 'none') {
    const list = [];
    for (let sq = 0; sq < CELLS; sq++) if (board[sq] === EMPTY && allowedByRestrict(restrict, ply, sq)) list.push(sq);
    return list;
}

// color の石を sq に置いたとき、挟んで取れる石のマス（2つずつの並び。なければ空の配列）。board には置いていない前提（置いたあとでも、sq 自身は見ないので同じ）
export function capturesAt(board, sq, color) {
    const r = rowOf(sq);
    const c = colOf(sq);
    const foe = 3 - color;
    const taken = [];
    for (const [dr, dc] of DIRS) {
        const r3 = r + dr * 3;
        const c3 = c + dc * 3;
        if (!inBoard(r3, c3)) continue;
        const a = cellOf(r + dr, c + dc);
        const b = cellOf(r + dr * 2, c + dc * 2);
        if (board[a] === foe && board[b] === foe && board[cellOf(r3, c3)] === color) taken.push(a, b);
    }
    return taken;
}

// sq を通る color の一番長い並び（board に color の石が置いてある前提）。5つ以上ならそのマスの並び、なければ null
export function lineThrough(board, sq, color, need = WIN_LINE) {
    const r = rowOf(sq);
    const c = colOf(sq);
    let best = null;
    for (const [dr, dc] of LINES) {
        const line = [sq];
        for (let k = 1; ; k++) {
            const rr = r + dr * k;
            const cc = c + dc * k;
            if (!inBoard(rr, cc) || board[cellOf(rr, cc)] !== color) break;
            line.push(cellOf(rr, cc));
        }
        for (let k = 1; ; k++) {
            const rr = r - dr * k;
            const cc = c - dc * k;
            if (!inBoard(rr, cc) || board[cellOf(rr, cc)] !== color) break;
            line.unshift(cellOf(rr, cc));
        }
        if (line.length >= need && (!best || line.length > best.length)) best = line;
    }
    return best;
}

// 盤全体から、color の5つ以上の並び（なければ null）
export function findLine(board, color) {
    for (let sq = 0; sq < CELLS; sq++) {
        if (board[sq] === color) {
            const line = lineThrough(board, sq, color);
            if (line) return line;
        }
    }
    return null;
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
