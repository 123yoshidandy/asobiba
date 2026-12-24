/**
 * 盤と、駒の動き・取り・勝ち負けの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * ダーマ（トルコ式ドラフツ）。盤は 8×8 のマスで、マスの番号は r*8+c（r は上から、c は左から）。盤の色の塗り分けはなく、全部のマスを使う
 * 駒：0 空き／1 黒の駒／2 白の駒／3 黒の王（スルタン）／4 白の王。陣営（side）は 1（黒）・2（白）。黒の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダム）。黒が先に動かす
 *
 * 始めの並び：各16個。黒は下から2段目と3段目（行 6・5）、白は上から2段目と3段目（行 1・2）に、すき間なく並べる。いちばん手前の段は空き
 * 駒の動き：前と左右に、隣の空きのマスへ1つ。後ろには動けない。黒の前は上、白の前は下
 * 駒の取り：前か左右にある隣の相手の駒を飛び越えて、すぐ向こうの空きのマスに止まる。飛び越えた駒は取る。後ろへは飛べない
 *           飛んだあと、同じ駒でさらに飛び越せるなら続けて飛ぶ（前・左右の中で向きを変えてよい）
 * 王（スルタン）：相手の最奥の段（黒は行 0、白は行 7）に止まった駒は、その手が終わったときに王に成る。連続して取っている途中で最奥の段に着いても、その手の間は駒のまま動き、手が終わって成る
 *           王は、縦横に何マスでも（途中が空きなら）動ける。後ろにも動ける。取りは、縦横に離れた相手の駒を、間が空きなら飛び越えて、その向こうの空きの好きなマスに止まる。続けて飛べる
 * 取りの決まり：取った駒は、飛び越えた直後に取り除く。空いたマスは同じ手の中で通れ、止まれる（それで新しい取りができることもある）
 *           王は、続けて取るとき、直前に飛んだ向きの真後ろ（180度）へは折り返せない。横に曲がるか、同じ向きに飛ぶ
 * 取る義務：取れる手が1つでもあるときは、必ず取る手を指す。そのうえ、いちばん多く取れる手を指さなければならない（王も駒も1個は1個として数える）。同じ数なら、どれを選んでもよい
 * 勝ち：相手の駒を全部取る、または、相手の番に相手が動けなければ勝ち
 * 引き分け：同じ局面（駒の並びと手番）が3回現れたとき／取りも、駒の前進（王でない駒が前へ進む手）もないまま、両者あわせて 40 手続いたとき
 */

export const N = 8;
export const CELLS = N * N;

export const EMPTY = 0;
export const FIRST = 1;          // 黒の陣営（先に動かす）
export const SECOND = 2;         // 白の陣営
export const SIDE_NAME = { 1: '黒', 2: '白' };
export const QUIET_LIMIT = 40;   // 取りも駒の動きもない手がこの数だけ続いたら引き分け
export const REPEAT_LIMIT = 3;   // 同じ局面がこの回数現れたら引き分け

export const sideOfSeat = (seat, firstSeat = 0) => (seat === firstSeat ? FIRST : SECOND);
export const otherSide = (side) => 3 - side;

// 駒の陣営（空きは 0）と、王か
export const sideOfPiece = (piece) => (piece ? ((piece - 1) % 2) + 1 : 0);
export const isKing = (piece) => piece > 2;
export const kingOf = (side) => side + 2;
export const manOf = (side) => side;

export const rowOf = (sq) => sq >> 3;
export const colOf = (sq) => sq & 7;
export const cellOf = (row, col) => row * N + col;
// 陣営が前へ進む行の向き（黒は上へ、白は下へ）と、最奥の行
export const forwardOf = (side) => (side === FIRST ? -1 : 1);
export const lastRowOf = (side) => (side === FIRST ? 0 : N - 1);

// 「列（左から A）・段（下から 1）」の呼び名
export const coordName = (sq) => `${'ABCDEFGH'[colOf(sq)]}${N - rowOf(sq)}`;

const inside = (r, c) => r >= 0 && r < N && c >= 0 && c < N;

// 始めの並び
export function startBoard() {
    const board = Array(CELLS).fill(EMPTY);
    for (let c = 0; c < N; c++) {
        board[cellOf(1, c)] = SECOND;
        board[cellOf(2, c)] = SECOND;
        board[cellOf(5, c)] = FIRST;
        board[cellOf(6, c)] = FIRST;
    }
    return board;
}

// 手は { from, to, path, over, capture, promote }。path は止まった所の並び（始めのマスを含む。連続ジャンプなら、着地ごとのマス）、
// over は飛び越えた駒のマスの並び（path の区間ごとに1つ）、promote は、手のあとに王に成るか
const makeMove = (board, path, over) => {
    const piece = board[path[0]];
    const to = path[path.length - 1];
    return { from: path[0], to, path, over, capture: over.length, promote: !isKing(piece) && rowOf(to) === lastRowOf(sideOfPiece(piece)) };
};

const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
// 駒（王でない）が進める向き：前と左右
const manDirs = (side) => [[forwardOf(side), 0], [0, -1], [0, 1]];

// 駒 from の取りの手（連続ジャンプを、飛べなくなるまでたどった手）。数の多さによる絞り込みはしない
export function capturesFrom(board, from) {
    const piece = board[from];
    const list = [];
    if (!piece) return list;
    const side = sideOfPiece(piece);
    const king = isKing(piece);
    const dirs = king ? ORTHO : manDirs(side);
    const work = [...board];   // 手の途中の盤。動く駒は持ち上げておき、飛び越えた駒はその場で取り除く
    work[from] = EMPTY;
    const path = [from];
    const over = [];
    const isEnemy = (sq) => work[sq] !== EMPTY && sideOfPiece(work[sq]) !== side;
    const free = (sq) => work[sq] === EMPTY;
    // lastR・lastC：直前に飛んだ向き（はじめは 0）
    const walk = (cur, lastR, lastC) => {
        let jumped = false;
        const r0 = rowOf(cur);
        const c0 = colOf(cur);
        for (const [dr, dc] of dirs) {
            // 直前の向きの真後ろへは折り返せない（王でない駒は、真後ろの隣が空いたばかりなので、もともと飛べない）
            if (over.length && dr === -lastR && dc === -lastC) continue;
            let r = r0 + dr;
            let c = c0 + dc;
            if (king) {
                while (inside(r, c) && free(cellOf(r, c))) { r += dr; c += dc; }
            }
            if (!inside(r, c) || !isEnemy(cellOf(r, c))) continue;
            const mid = cellOf(r, c);
            const enemy = work[mid];
            let lr = r + dr;
            let lc = c + dc;
            while (inside(lr, lc) && free(cellOf(lr, lc))) {
                const land = cellOf(lr, lc);
                jumped = true;
                work[mid] = EMPTY;
                path.push(land);
                over.push(mid);
                walk(land, dr, dc);
                over.pop();
                path.pop();
                work[mid] = enemy;
                if (!king) break;
                lr += dr;
                lc += dc;
            }
        }
        if (!jumped && over.length) list.push(makeMove(board, [...path], [...over]));
    };
    walk(from, 0, 0);
    return list;
}

// 記録にある取りの手を、止まったマスの並び（path）から組み立てる（途中で止まった取りや、最多でない取りも通す）。取りとして飛べない並びなら null
// 「取った駒を手の終わりまで盤に残す」決まりだった前の版の記録を、同じ局面に再生するためのもの。新しく指す手の判定には使わない
// 区間ごとに、間にある駒はちょうど1つなので、path だけで飛び越えた駒が決まる
export function recordedCapture(board, side, path) {
    const piece = board[path[0]];
    if (sideOfPiece(piece) !== side || path.length < 2) return null;
    const king = isKing(piece);
    const work = [...board];
    work[path[0]] = EMPTY;
    const over = [];
    let last = [0, 0];
    for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1], path[i]];
        const rows = rowOf(b) - rowOf(a);
        const cols = colOf(b) - colOf(a);
        const [dr, dc] = [Math.sign(rows), Math.sign(cols)];
        if ((rows !== 0) === (cols !== 0) || work[b] !== EMPTY) return null;
        if (king ? i > 1 && dr === -last[0] && dc === -last[1] : Math.abs(rows + cols) !== 2 || dr === -forwardOf(side)) return null;
        const between = [];
        for (let sq = a + dr * N + dc; sq !== b; sq += dr * N + dc) if (work[sq] !== EMPTY) between.push(sq);
        if (between.length !== 1 || sideOfPiece(work[between[0]]) === side) return null;
        work[between[0]] = EMPTY;
        over.push(between[0]);
        last = [dr, dc];
    }
    return makeMove(board, [...path], over);
}

// 駒 from の取らない動き
export function stepsFrom(board, from) {
    const piece = board[from];
    if (!piece) return [];
    const side = sideOfPiece(piece);
    const king = isKing(piece);
    const list = [];
    for (const [dr, dc] of king ? ORTHO : manDirs(side)) {
        let r = rowOf(from) + dr;
        let c = colOf(from) + dc;
        while (inside(r, c) && board[cellOf(r, c)] === EMPTY) {
            list.push(makeMove(board, [from, cellOf(r, c)], []));
            if (!king) break;
            r += dr;
            c += dc;
        }
    }
    return list;
}

// side の指せるすべての手。取れるなら、いちばん多く取る手だけ
export function legalMoves(board, side) {
    let captures = [];
    for (let from = 0; from < CELLS; from++) {
        if (sideOfPiece(board[from]) === side) captures.push(...capturesFrom(board, from));
    }
    if (captures.length) {
        const most = Math.max(...captures.map(m => m.capture));
        return captures.filter(m => m.capture === most);
    }
    const steps = [];
    for (let from = 0; from < CELLS; from++) {
        if (sideOfPiece(board[from]) === side) steps.push(...stepsFrom(board, from));
    }
    return steps;
}

// 手の並び（path）が同じ手を探す（なければ null）
export function findMove(board, side, path) {
    if (!Array.isArray(path) || path.length < 2) return null;
    return legalMoves(board, side).find(m => m.path.length === path.length && m.path.every((sq, i) => sq === path[i])) ?? null;
}

// 盤上の駒の数 { 1: 黒, 2: 白 }（王も数える）
export function countPieces(board) {
    const counts = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) counts[sideOfPiece(v)]++; });
    return counts;
}

// 動かした後の盤（新しい配列）と、取れた駒
export function boardAfter(board, move) {
    const next = [...board];
    const piece = next[move.from];
    next[move.from] = EMPTY;
    move.over.forEach(sq => { next[sq] = EMPTY; });
    next[move.to] = move.promote ? kingOf(sideOfPiece(piece)) : piece;
    return { board: next, taken: [...move.over] };
}

// 手の途中まで動かした盤（画面の連続ジャンプの途中表示用）。path の先頭から count 個の点まで進めた形（count は 1 以上）。飛び越えた駒は取った形で見せる
export function boardAtStep(board, path, count) {
    const next = [...board];
    const piece = next[path[0]];
    next[path[0]] = EMPTY;
    for (let i = 1; i < count; i++) {
        const a = path[i - 1];
        const b = path[i];
        const dr = Math.sign(rowOf(b) - rowOf(a));
        const dc = Math.sign(colOf(b) - colOf(a));
        // 区間の中にある相手の駒を取る（区間には、飛び越える駒が1つだけある）
        for (let r = rowOf(a) + dr, c = colOf(a) + dc; r !== rowOf(b) || c !== colOf(b); r += dr, c += dc) next[cellOf(r, c)] = EMPTY;
    }
    next[path[count - 1]] = piece;
    return next;
}

// 局面の見分け（引き分けの数え方に使う）：駒の並びと手番の陣営
export const positionKey = (board, side) => `${board.join('')}${side}`;
