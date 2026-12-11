/**
 * 盤と、駒の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は 5×5 の格子の交点25点。点の番号は r*5+c（r は上から、c は左から）
 * 駒：0 空き／1 ヤギ／2 トラ。陣営（side）：1 ヤギ／2 トラ。ヤギの席は goatSeat（既定は席0。オンラインでは毎回ランダム）で、ヤギが先手
 *
 * 線：縦横は、隣り合う点どうしに引かれる。斜めの線は、(行+列) が偶数の点どうしにだけ引かれる（四隅・中央・辺の中点など13点）
 * 始め：トラ4頭は四隅。ヤギ20頭は手元にあり、盤は空き
 * ヤギの番：手元にヤギがいるあいだは、空いている点のどこかへ1頭置く（動かすことはできない）。20頭を置き終えたら、線でつながった隣の空き点へ1つ動かす
 * トラの番：線でつながった隣の空き点へ1つ動く。または、隣のヤギを、同じ線の向こう側の空き点へ飛び越えて取る（取るのは1手に1頭まで。取ることは義務ではない）
 * 勝ち：ヤギを CAPTURE_WIN 頭取れば、トラの勝ち。トラの番に、4頭とも動けなければ、ヤギの勝ち。ヤギを置き終えたあと、ヤギの番に動かせるヤギがなければ、トラの勝ち
 * 引き分け：同じ局面（盤・手番・手元のヤギの数）が3回になったとき。または MAX_PLY 手に達したとき
 */

export const SIZE = 5;
export const CELLS = SIZE * SIZE;
export const GOATS_TOTAL = 20;
export const CAPTURE_WIN = 5;
export const MAX_PLY = 400;
export const REPEAT_LIMIT = 3;

export const EMPTY = 0;
export const GOAT = 1;
export const TIGER = 2;
// 陣営（駒の番号と同じ）
export const GOAT_SIDE = 1;
export const TIGER_SIDE = 2;
export const SIDE_NAME = { 1: 'ヤギ', 2: 'トラ' };
export const TIGER_START = [0, 4, 20, 24];

export const sideOfSeat = (seat, goatSeat = 0) => (seat === goatSeat ? GOAT_SIDE : TIGER_SIDE);
export const otherSide = (side) => 3 - side;

export const rowOf = (sq) => Math.floor(sq / SIZE);
export const colOf = (sq) => sq % SIZE;
export const cellOf = (r, c) => r * SIZE + c;
const inBoard = (r, c) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;
export const isPoint = (sq) => Number.isInteger(sq) && sq >= 0 && sq < CELLS;
export const POINTS = Array.from({ length: CELLS }, (_, i) => i);

// 「C2」のような呼び名（列は A〜E、行は下の端を 1 とする）
export const coordName = (sq) => `${'ABCDE'[colOf(sq)]}${SIZE - rowOf(sq)}`;

const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

// 盤の表：steps[sq]＝隣の点 [{ to }]、jumps[sq]＝飛び越せる組 [{ over, land }]、edges＝線（[小さい点, 大きい点]）
function buildTopology() {
    const steps = Array.from({ length: CELLS }, () => []);
    const jumps = Array.from({ length: CELLS }, () => []);
    const edges = [];
    for (const sq of POINTS) {
        const r = rowOf(sq);
        const c = colOf(sq);
        const dirs = (r + c) % 2 === 0 ? [...ORTHO, ...DIAG] : ORTHO;
        for (const [dr, dc] of dirs) {
            if (!inBoard(r + dr, c + dc)) continue;
            const to = cellOf(r + dr, c + dc);
            steps[sq].push({ to, dr, dc });
            if (to > sq) edges.push([sq, to]);
            if (inBoard(r + 2 * dr, c + 2 * dc)) jumps[sq].push({ over: to, land: cellOf(r + 2 * dr, c + 2 * dc), dr, dc });
        }
    }
    return { steps, jumps, edges };
}
const TOPOLOGY = buildTopology();
export const topology = () => TOPOLOGY;

// 始めの盤：トラが四隅
export function startBoard() {
    const b = Array(CELLS).fill(EMPTY);
    for (const sq of TIGER_START) b[sq] = TIGER;
    return b;
}

export const countOf = (board, piece) => board.reduce((n, v) => n + (v === piece ? 1 : 0), 0);
export const tigerSquares = (board) => POINTS.filter(sq => board[sq] === TIGER);

/**
 * 手 { kind: 'place' | 'move', from（置くときは -1）, to, over（飛び越して取るヤギの点。なければ -1） }
 * ヤギの手：手元に inHand 頭いるなら、空き点への「置く」だけ。いなければ、隣の空き点への「動かす」
 */
export function goatMoves(board, inHand) {
    const list = [];
    if (inHand > 0) {
        for (const to of POINTS) if (board[to] === EMPTY) list.push({ kind: 'place', from: -1, to, over: -1 });
        return list;
    }
    for (const from of POINTS) {
        if (board[from] !== GOAT) continue;
        for (const s of TOPOLOGY.steps[from]) if (board[s.to] === EMPTY) list.push({ kind: 'move', from, to: s.to, over: -1 });
    }
    return list;
}

// 1頭のトラの手（歩き・飛び越え）
export function tigerMovesFrom(board, from) {
    const list = [];
    for (const s of TOPOLOGY.steps[from]) if (board[s.to] === EMPTY) list.push({ kind: 'move', from, to: s.to, over: -1 });
    for (const j of TOPOLOGY.jumps[from]) if (board[j.over] === GOAT && board[j.land] === EMPTY) list.push({ kind: 'move', from, to: j.land, over: j.over });
    return list;
}

export function tigerMoves(board) {
    const list = [];
    for (const from of POINTS) if (board[from] === TIGER) list.push(...tigerMovesFrom(board, from));
    return list;
}

export function movesOf(board, side, inHand) {
    return side === GOAT_SIDE ? goatMoves(board, inHand) : tigerMoves(board);
}

// トラが、いま動けるか
export function tigerCanMove(board) {
    for (const from of POINTS) {
        if (board[from] !== TIGER) continue;
        for (const s of TOPOLOGY.steps[from]) if (board[s.to] === EMPTY) return true;
        for (const j of TOPOLOGY.jumps[from]) if (board[j.over] === GOAT && board[j.land] === EMPTY) return true;
    }
    return false;
}

// 手を盤に反映する（盤を書き換える）。動かした駒の種類を返す。戻すときは undoMove に同じ手と、その駒の種類を渡す
export function applyMove(board, move, side) {
    const piece = move.kind === 'place' ? GOAT : board[move.from];
    if (move.kind === 'move') board[move.from] = EMPTY;
    if (move.over >= 0) board[move.over] = EMPTY;
    board[move.to] = piece;
    return piece;
}

export function undoMove(board, move, piece) {
    board[move.to] = EMPTY;
    if (move.kind === 'move') board[move.from] = piece;
    if (move.over >= 0) board[move.over] = GOAT;
}

export const sameMove = (a, b) => a.kind === b.kind && a.from === b.from && a.to === b.to;

// 同じ局面かを調べる鍵（盤・手番の陣営・手元のヤギの数）。数にした要約（hashKey）は、CPU が「繰り返しになる手」を避けるのに使う
export const positionKey = (board, side, inHand) => `${board.join('')}${side}${inHand}`;
export function hashKey(key) {
    let h = 0x811C9DC5;
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
    return h >>> 0;
}
