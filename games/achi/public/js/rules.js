/**
 * 盤の形と、置ける点・動ける先・並びの判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は 3×3 の交点（9点）。点の番号は、上の左から右へ、下の段へ 0〜8（名前は 1〜9）
 *     1 ─ 2 ─ 3
 *     │ ╲ │ ╱ │
 *     4 ─ 5 ─ 6
 *     │ ╱ │ ╲ │
 *     7 ─ 8 ─ 9
 * 線でつながる隣：縦と横の隣、そして斜めの線（四隅と中央の間の4本）。辺の真ん中の点（2・4・6・8）に斜めの線はない
 * 並び：縦3・横3・斜め2（四隅どうしを中央で結ぶ線）の8本。同じ色の駒を3つ並べたら勝ち
 * 駒：0 なし／1 白（先手）／2 黒（後手）。先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 進め方：はじめは、交互に1つずつ、空き点へ駒を置く（各自4個。計8個）。置き終えたら、自分の駒を線に沿って隣の空き点へ1つ動かす
 * 局面の段階は、盤の上の駒の数で決まる（8個未満なら置く段階、8個なら動かす段階。駒は取られない）
 *
 * 駒3個の遊び方（three。タパタン）：各自3個（6個で置き終える）。先手の最初の1手は、中央に置けない。ほかは同じ
 */

export const SIDE = 3;
export const CELLS = 9;
export const CENTER = 4;
export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export const PIECES = 4;            // 各自の駒の数
export const TOTAL = PIECES * 2;    // 置き終えたときの、盤の上の駒の数
export const PIECES_THREE = 3;      // 駒3個の遊び方の、各自の駒の数
export const piecesOf = (three) => (three ? PIECES_THREE : PIECES);
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? WHITE : BLACK);
export const other = (color) => 3 - color;
export const COLOR_NAME = { 1: '白', 2: '黒' };

// 点の名前：1〜9（上の左から右へ、下の段へ）
export const ptName = (pt) => String(pt + 1);
export const ptOf = (name) => Number(name) - 1;

// 画面での点の位置（盤の幅・高さに対する %）
export const GRID = [18, 50, 82];
export const POSITIONS = Array.from({ length: CELLS }, (_, pt) => ({ x: GRID[pt % SIDE], y: GRID[Math.floor(pt / SIDE)] }));

// 並び（3つの点）：横3・縦3・斜め2
export const LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
];

// 盤の線（駒が動ける、隣り合う点の組）：縦横の隣と、四隅と中央の間の斜め4本
export const EDGES = (() => {
    const edges = [];
    for (let pt = 0; pt < CELLS; pt++) {
        if (pt % SIDE < SIDE - 1) edges.push([pt, pt + 1]);
        if (pt < CELLS - SIDE) edges.push([pt, pt + SIDE]);
    }
    for (const corner of [0, 2, 6, 8]) edges.push([corner, CENTER]);
    return edges;
})();

export const NEIGHBORS = Array.from({ length: CELLS }, () => []);
EDGES.forEach(([a, b]) => { NEIGHBORS[a].push(b); NEIGHBORS[b].push(a); });
NEIGHBORS.forEach(list => list.sort((x, y) => x - y));

export const initialBoard = () => Array(CELLS).fill(EMPTY);

export const countOn = (board, color) => board.reduce((n, s) => n + (s === color ? 1 : 0), 0);
export const stonesOn = (board) => board.reduce((n, s) => n + (s ? 1 : 0), 0);

// 局面の段階：place（置く）・move（動かす）
export const phaseOf = (board, three = false) => (stonesOn(board) < piecesOf(three) * 2 ? 'place' : 'move');

// color が3つ並べている並び（なければ null）
export function lineOf(board, color) {
    return LINES.find(line => line.every(pt => board[pt] === color)) ?? null;
}

// 置ける点（置く段階の手）。駒3個の遊び方では、盤が空のとき（先手の最初の1手）は中央を除く
export function placeList(board, three = false) {
    const list = [];
    const noCenter = three && stonesOn(board) === 0;
    for (let to = 0; to < CELLS; to++) if (board[to] === EMPTY && !(noCenter && to === CENTER)) list.push(to);
    return list;
}

// 動かせる手（from → to。動かす段階の手）
export function moveList(board, color) {
    const list = [];
    for (let from = 0; from < CELLS; from++) {
        if (board[from] !== color) continue;
        for (const to of NEIGHBORS[from]) if (board[to] === EMPTY) list.push({ from, to });
    }
    return list;
}

export const isLegalPlace = (board, to, three = false) => phaseOf(board, three) === 'place' && placeList(board, three).includes(to);
export const isLegalMove = (board, color, from, to, three = false) => phaseOf(board, three) === 'move' && moveList(board, color).some(m => m.from === from && m.to === to);

// ふたつの点が線でつながっているか
export const adjacent = (a, b) => NEIGHBORS[a].includes(b);
