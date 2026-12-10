/**
 * 盤と、つながりの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 11×11 の菱形に並んだ六角形のマス。マスの番号は r*11+c（r は上から 0〜10、c は左から 0〜10）
 * 六角形は、(r, c) の隣が (r, c-1)・(r, c+1)・(r-1, c)・(r-1, c+1)・(r+1, c-1)・(r+1, c) の6つ（行が下がるごとに半マス右へずれる並び）
 * 石：0 空き／1 赤／2 青。赤は上の辺（r=0）と下の辺（r=10）、青は左の辺（c=0）と右の辺（c=10）をつなぐ
 * 赤が先手。赤の席は redSeat（既定は席0。スワップをすると入れ替わる。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 */

export const SIZE = 11;
export const CELLS = SIZE * SIZE;
export const EMPTY = 0;
export const RED = 1;
export const BLUE = 2;
export const colorOf = (seat, redSeat = 0) => (seat === redSeat ? RED : BLUE);
export const other = (color) => 3 - color;

export const rowOf = (sq) => Math.floor(sq / SIZE);
export const colOf = (sq) => sq % SIZE;
export const cellOf = (row, col) => row * SIZE + col;
export const inBoard = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE;

// 隣のマスの向き（行・列の差）
const DIRS = [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, -1], [1, 0]];

export const NEIGHBORS = Array.from({ length: CELLS }, (_, sq) => {
    const list = [];
    for (const [dr, dc] of DIRS) {
        const r = rowOf(sq) + dr;
        const c = colOf(sq) + dc;
        if (inBoard(r, c)) list.push(cellOf(r, c));
    }
    return list;
});

// 「ブリッジ」：1つ飛ばしの位置で、共通の隣が2つあるマス。2つとも空いていれば、相手は両方は塞げないので、つながったのと同じ
// 各要素は [相手のマス, 共通の隣, 共通の隣]
export const BRIDGES = Array.from({ length: CELLS }, (_, sq) => {
    const list = [];
    const seen = new Set();
    for (const n of NEIGHBORS[sq]) {
        for (const m of NEIGHBORS[n]) {
            if (m === sq || NEIGHBORS[sq].includes(m) || seen.has(m)) continue;
            const common = NEIGHBORS[sq].filter(x => NEIGHBORS[m].includes(x));
            if (common.length === 2) {
                seen.add(m);
                list.push([m, common[0], common[1]]);
            }
        }
    }
    return list;
});

export const emptyBoard = () => Array(CELLS).fill(EMPTY);

// 「C4」のような呼び名（列は A〜K、行は 1〜11）
export const coordName = (sq) => `${'ABCDEFGHIJK'[colOf(sq)]}${rowOf(sq) + 1}`;

// color が目指す2つの辺：start 側と goal 側
export const onStartEdge = (color, sq) => (color === RED ? rowOf(sq) === 0 : colOf(sq) === 0);
export const onGoalEdge = (color, sq) => (color === RED ? rowOf(sq) === SIZE - 1 : colOf(sq) === SIZE - 1);

// color の石で、2つの辺をつなぐ一番短い道（マスの並び。始めの辺から終わりの辺の順）。つながっていなければ null
export function winPath(board, color) {
    const from = new Array(CELLS).fill(-2);
    const queue = [];
    for (let sq = 0; sq < CELLS; sq++) {
        if (board[sq] === color && onStartEdge(color, sq)) {
            from[sq] = -1;
            queue.push(sq);
        }
    }
    for (let head = 0; head < queue.length; head++) {
        const sq = queue[head];
        if (onGoalEdge(color, sq)) {
            const path = [];
            for (let at = sq; at !== -1; at = from[at]) path.push(at);
            return path.reverse();
        }
        for (const n of NEIGHBORS[sq]) {
            if (board[n] === color && from[n] === -2) {
                from[n] = sq;
                queue.push(n);
            }
        }
    }
    return null;
}

export const isConnected = (board, color) => winPath(board, color) !== null;

// 勝った色（まだなら null）。ヘックスは引き分けがなく、盤が埋まれば必ずどちらかがつながる
export function winnerColor(board) {
    if (isConnected(board, RED)) return RED;
    if (isConnected(board, BLUE)) return BLUE;
    return null;
}

export const isEmptyAt = (board, sq) => Number.isInteger(sq) && sq >= 0 && sq < CELLS && board[sq] === EMPTY;

export function legalMoves(board) {
    const list = [];
    for (let sq = 0; sq < CELLS; sq++) if (board[sq] === EMPTY) list.push(sq);
    return list;
}

export function countStones(board) {
    let red = 0;
    let blue = 0;
    board.forEach(s => {
        if (s === RED) red++;
        else if (s === BLUE) blue++;
    });
    return { red, blue, empty: CELLS - red - blue };
}

// 次に打つ色（赤と青の石の数が同じなら赤、赤が1つ多ければ青）
export const colorToMove = (board) => {
    const { red, blue } = countStones(board);
    return red === blue ? RED : BLUE;
};
