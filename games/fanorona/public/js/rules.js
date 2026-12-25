/**
 * 盤と、駒の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * ファノロナ（マダガスカルの古典）。盤は 9列×5行の格子の交点45か所。点の番号は r*9+c（r は上から、c は左から）
 * 駒：0 空き／1 白／2 黒。陣営（side）は駒と同じ番号で、白が先手。始めは、上2行が黒、下2行が白、真ん中の行は交互に並べて中央の点だけ空ける（22個ずつ）
 *
 * 線：縦横は、隣り合う点どうしに引かれる。斜めの線は、(行+列) が偶数の点どうしにだけ引かれる（奇数の点からは斜めに動けない）
 * 動き：自分の駒を、線でつながった隣の空き点へ、1つだけ動かす
 * 取り：動いたあとに、次の形があれば、相手の駒を取る（接近と後退の両方の形があるときは、どちらで取るかを選ぶ）
 *   接近：動いた向きの、着いた点のすぐ先に相手の駒があれば、それと、その先に同じ線で続く相手の駒を、途切れるところまで全部取る
 *   後退：動いた向きと逆の、元いた点のすぐ後ろに相手の駒があれば、それと、その後ろに同じ線で続く相手の駒を、途切れるところまで全部取る
 * 義務：取れる動きがあるなら、取る動きをしなければならない（取れる動きがなければ、取らない動き＝パイカを自由に指す）
 * 連続：取ったあと、同じ駒でさらに取れるなら、同じ番のうちに続けて動ける（続けるか止めるかは選べる）。ただし、
 *   ・その番に通った点（始めの点を含む）には戻れない
 *   ・直前と同じ向きには続けて動けない
 *   ・続ける動きは、必ず取る動きでなければならない
 * 勝ち：相手の駒を全部取れば勝ち。動かせる手がなければ負け
 * 引き分け：取る手のないまま QUIET_LIMIT 番続いたとき、または MAX_TURNS 番に達したとき
 *
 * ヴェラ（再戦の特別局）：前の勝者が黒、前の敗者が白（先手）。黒の駒が VELA_LEFT 個になるまでは、
 *   ・白は必ず取る動きをする。取れるのは、動いた駒にいちばん近い1個だけで、続けては取れない
 *   ・黒は取れない（隣の空き点へ動くだけ）。ただし、白が取れる形を残す動きしか指せない（指せる動きがなければ黒の負け）
 *   黒が VELA_LEFT 個になったら、そのあとはふつうの決まり
 */

export const COLS = 9;
export const ROWS = 5;
export const CELLS = COLS * ROWS;
export const QUIET_LIMIT = 30;
export const MAX_TURNS = 300;

export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export const SIDE_NAME = { 1: '白', 2: '黒' };
export const otherSide = (side) => 3 - side;
export const sideOfSeat = (seat, whiteSeat = 0) => (seat === whiteSeat ? WHITE : BLACK);

export const rowOf = (sq) => Math.floor(sq / COLS);
export const colOf = (sq) => sq % COLS;
export const cellOf = (r, c) => r * COLS + c;
// 「E3」のような呼び名（列は A〜I、行は下の端を 1 とする）
export const coordName = (sq) => `${'ABCDEFGHI'[colOf(sq)]}${ROWS - rowOf(sq)}`;
// 斜めの線がある点か
export const hasDiagonals = (sq) => (rowOf(sq) + colOf(sq)) % 2 === 0;

// 向き。番号 d の逆向きは d ^ 1
export const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];
export const DIR_NAME = ['上', '下', '左', '右', '左上', '右下', '右上', '左下'];

// 点 sq から向き d に進んだ点（なければ -1）
export const NEXT = new Int8Array(CELLS * 8).fill(-1);
for (let sq = 0; sq < CELLS; sq++) {
    const r = rowOf(sq);
    const c = colOf(sq);
    for (let d = 0; d < 8; d++) {
        if (d >= 4 && !hasDiagonals(sq)) continue;
        const nr = r + DIRS[d][0];
        const nc = c + DIRS[d][1];
        if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
        NEXT[sq * 8 + d] = cellOf(nr, nc);
    }
}
export const next = (sq, d) => NEXT[sq * 8 + d];

// 線（盤に引く線分）[[点, 点]]
export const EDGES = [];
for (let sq = 0; sq < CELLS; sq++) {
    for (const d of [1, 3, 5, 7]) {
        const to = NEXT[sq * 8 + d];
        if (to >= 0) EDGES.push([sq, to]);
    }
}

// 始めの並び
export function startBoard() {
    const b = Array(CELLS).fill(EMPTY);
    for (let c = 0; c < COLS; c++) {
        b[cellOf(0, c)] = BLACK;
        b[cellOf(1, c)] = BLACK;
        b[cellOf(3, c)] = WHITE;
        b[cellOf(4, c)] = WHITE;
    }
    // 真ん中の行：黒 白 黒 白 □ 黒 白 黒 白
    [BLACK, WHITE, BLACK, WHITE, EMPTY, BLACK, WHITE, BLACK, WHITE].forEach((v, c) => { b[cellOf(2, c)] = v; });
    return b;
}

export function countPieces(board) {
    const n = [0, 0, 0];
    for (let i = 0; i < CELLS; i++) n[board[i]]++;
    return n; // n[1] 白・n[2] 黒
}

// start から向き d に、相手の駒が続くあいだの点
function collect(board, start, d, enemy) {
    const caps = [];
    for (let p = start; p >= 0 && board[p] === enemy; p = NEXT[p * 8 + d]) caps.push(p);
    return caps;
}

/**
 * 駒 from（side の駒）の、取る動き [{ from, to, d, kind: 'approach' | 'withdraw', caps }]
 * visited：その番に通った点の印（Uint8Array か null）。lastDir：直前の向き（なければ -1）。どちらも連続して取る途中の制限
 */
export function captureSteps(board, from, side, visited = null, lastDir = -1, out = []) {
    const enemy = 3 - side;
    for (let d = 0; d < 8; d++) {
        if (d === lastDir) continue;
        const to = NEXT[from * 8 + d];
        if (to < 0 || board[to] !== EMPTY || (visited && visited[to])) continue;
        const ahead = NEXT[to * 8 + d];
        if (ahead >= 0 && board[ahead] === enemy) out.push({ from, to, d, kind: 'approach', caps: collect(board, ahead, d, enemy) });
        const back = NEXT[from * 8 + (d ^ 1)];
        if (back >= 0 && board[back] === enemy) out.push({ from, to, d, kind: 'withdraw', caps: collect(board, back, d ^ 1, enemy) });
    }
    return out;
}

// 取らない動き（パイカ）[{ from, to, d, kind: 'paika', caps: [] }]
export function paikaSteps(board, side, out = []) {
    for (let from = 0; from < CELLS; from++) {
        if (board[from] !== side) continue;
        for (let d = 0; d < 8; d++) {
            const to = NEXT[from * 8 + d];
            if (to >= 0 && board[to] === EMPTY) out.push({ from, to, d, kind: 'paika', caps: [] });
        }
    }
    return out;
}

// 番の始めに指せる動き：取れる動きがあれば取る動きだけ、なければパイカ
export function openingSteps(board, side) {
    const list = [];
    for (let from = 0; from < CELLS; from++) {
        if (board[from] === side) captureSteps(board, from, side, null, -1, list);
    }
    return list.length ? list : paikaSteps(board, side);
}

export const VELA_LEFT = 5;
// ヴェラの前半（黒が取れない間）か
export const velaActive = (board, vela) => Boolean(vela) && countPieces(board)[BLACK] > VELA_LEFT;

// ヴェラの前半に指せる動き。盤は一時的に書き換えるが、戻して返す
export function velaSteps(board, side) {
    if (side === WHITE) {
        const list = [];
        for (let from = 0; from < CELLS; from++) {
            if (board[from] === WHITE) captureSteps(board, from, WHITE, null, -1, list);
        }
        return list.map(step => ({ ...step, caps: step.caps.slice(0, 1) })); // caps の先頭が、いちばん近い駒
    }
    return paikaSteps(board, BLACK).filter(step => {
        applyStep(board, step, BLACK);
        let open = false;
        for (let from = 0; from < CELLS && !open; from++) open = board[from] === WHITE && captureSteps(board, from, WHITE).length > 0;
        undoStep(board, step, BLACK);
        return open;
    });
}

// 動きを盤に反映する（盤を書き換える）。戻すときは undoStep
export function applyStep(board, step, side) {
    board[step.from] = EMPTY;
    for (const sq of step.caps) board[sq] = EMPTY;
    board[step.to] = side;
}

export function undoStep(board, step, side) {
    board[step.to] = EMPTY;
    for (const sq of step.caps) board[sq] = 3 - side;
    board[step.from] = side;
}

export const sameStep = (a, b) => a.from === b.from && a.to === b.to && a.kind === b.kind;
export const visitedMask = (list) => {
    const mask = new Uint8Array(CELLS);
    for (const sq of list) mask[sq] = 1;
    return mask;
};
