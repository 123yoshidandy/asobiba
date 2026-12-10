/**
 * 盤と駒の動かし方（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 8×8。マスの番号は r*8+c（r は上から 0〜7、c は左から 0〜7）。駒が乗るのは、(r+c) が奇数の暗いマス（32マス）だけ
 * 棋譜の名前は列 a〜h・行 1〜8（a1 が左下、a8 が左上。r=7 が行1）
 * 駒：0 空き／1 赤の駒／2 白の駒／3 赤のキング／4 白のキング。赤が先手で、盤の下側から上へ進む。白は上から下へ進む
 * 最初の配置：赤は下の3段（r=5〜7）、白は上の3段（r=0〜2）の暗いマスに12個ずつ
 *
 * ルール（アメリカンチェッカー＝イングリッシュ・ドラフツ）
 * - 駒（ふつうの駒）は斜め前の空きマスへ1つ進む。キングは斜めの前後どちらにも1つ進める
 * - 斜め隣の相手の駒の向こうが空いていれば、跳び越えて取れる。ふつうの駒は前だけ、キングは前後どちらも取れる
 * - 取れる手があれば必ず取る（取れる手のうち、どれを選んでもよい。多く取れる手を選ぶ決まりはない）
 * - 取ったあとに続けて取れるなら、続けて跳ぶ（連続ジャンプ）。途中でやめられない。同じ駒は2回取れない
 * - 取られた駒は、その手が終わるまで盤に残る（その上を跳ぶことも、そこへ降りることもできない）
 * - ふつうの駒が奥の端の段に着くとキングになる。ジャンプの途中で着いたときは、そこで手が終わる
 */

export const SIZE = 8;
export const CELLS = 64;
export const EMPTY = 0;
export const RED_MAN = 1;
export const WHITE_MAN = 2;
export const RED_KING = 3;
export const WHITE_KING = 4;
export const RED = 1;
export const WHITE = 2;

export const colorOfPiece = (p) => (p === 0 ? 0 : p === RED_MAN || p === RED_KING ? RED : WHITE);
export const isKing = (p) => p >= RED_KING;
export const other = (color) => 3 - color;
// 席の駒の色（赤の席だけ赤）
export const colorOf = (seat, redSeat = 0) => (seat === redSeat ? RED : WHITE);
export const isPlayable = (sq) => ((sq >> 3) + (sq & 7)) % 2 === 1;

export const sqName = (sq) => `${'abcdefgh'[sq % 8]}${8 - Math.floor(sq / 8)}`;
export const sqOf = (name) => (8 - Number(name[1])) * 8 + (name.charCodeAt(0) - 97);
export const pathName = (path, caps = []) => path.map(sqName).join(caps.length ? '×' : '→');

const UP = [[-1, -1], [-1, 1]];
const DOWN = [[1, -1], [1, 1]];
const ALL = [...UP, ...DOWN];
// 駒の動く向き（行の増え方・列の増え方）
export const dirsOf = (piece) => (isKing(piece) ? ALL : colorOfPiece(piece) === RED ? UP : DOWN);
// 成る段（赤は上の端、白は下の端）
export const kingRow = (color) => (color === RED ? 0 : 7);

export function initialBoard() {
    const board = Array(CELLS).fill(EMPTY);
    for (let sq = 0; sq < CELLS; sq++) {
        if (!isPlayable(sq)) continue;
        const r = Math.floor(sq / 8);
        if (r <= 2) board[sq] = WHITE_MAN;
        else if (r >= 5) board[sq] = RED_MAN;
    }
    return board;
}

const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

// from から続けて取れる手を集める。caps は取った駒のマス（その手が終わるまで盤に残る）、origin は動かす駒の元のマス（空いたものとして扱う）
function collectJumps(board, origin, piece, from, path, caps, out) {
    const color = colorOfPiece(piece);
    let extended = false;
    for (const [dr, dc] of dirsOf(piece)) {
        const r = Math.floor(from / 8);
        const c = from % 8;
        if (!inside(r + 2 * dr, c + 2 * dc)) continue;
        const over = (r + dr) * 8 + c + dc;
        const land = (r + 2 * dr) * 8 + c + 2 * dc;
        if (colorOfPiece(board[over]) !== other(color) || caps.includes(over)) continue;
        if (board[land] !== EMPTY && land !== origin) continue;
        if (caps.includes(land)) continue;
        extended = true;
        const nextCaps = [...caps, over];
        const nextPath = [...path, land];
        if (!isKing(piece) && Math.floor(land / 8) === kingRow(color)) {
            // 成る段に着いたら、そこで手が終わる
            out.push({ path: nextPath, caps: nextCaps, promote: true });
        } else {
            collectJumps(board, origin, piece, land, nextPath, nextCaps, out);
        }
    }
    if (!extended && caps.length) out.push({ path, caps, promote: false });
}

// color の手番で指せる手。{ path: [元のマス, 着くマス…], caps: [取る駒のマス…], promote: 成るか }。取れる手があれば、取る手だけ
export function legalMoves(board, color) {
    const jumps = [];
    const steps = [];
    for (let sq = 0; sq < CELLS; sq++) {
        const piece = board[sq];
        if (colorOfPiece(piece) !== color) continue;
        collectJumps(board, sq, piece, sq, [sq], [], jumps);
        if (jumps.length) continue;
        const r = Math.floor(sq / 8);
        const c = sq % 8;
        for (const [dr, dc] of dirsOf(piece)) {
            if (!inside(r + dr, c + dc)) continue;
            const to = (r + dr) * 8 + c + dc;
            if (board[to] !== EMPTY) continue;
            steps.push({ path: [sq, to], caps: [], promote: !isKing(piece) && r + dr === kingRow(color) });
        }
    }
    return jumps.length ? jumps : steps;
}

// 手を指したあとの盤（もとの盤は変えない）
export function applyMove(board, move) {
    const next = [...board];
    const from = move.path[0];
    const to = move.path.at(-1);
    const piece = next[from];
    next[from] = EMPTY;
    move.caps.forEach(sq => { next[sq] = EMPTY; });
    next[to] = move.promote ? piece + 2 : piece;
    return next;
}

export function countPieces(board) {
    const n = { red: 0, white: 0, redKings: 0, whiteKings: 0 };
    board.forEach(p => {
        if (p === RED_MAN) n.red++;
        else if (p === RED_KING) { n.red++; n.redKings++; }
        else if (p === WHITE_MAN) n.white++;
        else if (p === WHITE_KING) { n.white++; n.whiteKings++; }
    });
    return n;
}

export const samePath = (a, b) => a.length === b.length && a.every((sq, i) => sq === b[i]);
