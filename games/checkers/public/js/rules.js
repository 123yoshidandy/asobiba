/**
 * 盤と駒の動かし方（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 8×8（既定）か 10×10。盤の大きさは、盤の配列の長さ（64 か 100）から分かる。以下は 8×8 の場合
 * マスの番号は r*8+c（r は上から 0〜7、c は左から 0〜7）。駒が乗るのは、(r+c) が奇数の暗いマス（32マス）だけ
 * 棋譜の名前は列 a〜h・行 1〜8（a1 が左下、a8 が左上。r=7 が行1）
 * 駒：0 空き／1 赤の駒／2 白の駒／3 赤のキング／4 白のキング。赤が先手で、盤の下側から上へ進む。白は上から下へ進む
 * 最初の配置：赤は下の3段（r=5〜7）、白は上の3段（r=0〜2）の暗いマスに12個ずつ
 * 10×10 は、4段ずつ（r=6〜9 と r=0〜3）に20個ずつ。駒の動かし方や取り方は 8×8 と同じ（盤と駒の数だけが違う）
 *
 * ルール（アメリカンチェッカー＝イングリッシュ・ドラフツ）
 * - 駒（ふつうの駒）は斜め前の空きマスへ1つ進む。キングは斜めの前後どちらにも1つ進める
 * - 斜め隣の相手の駒の向こうが空いていれば、跳び越えて取れる。ふつうの駒は前だけ、キングは前後どちらも取れる
 * - 取れる手があれば必ず取る（取れる手のうち、どれを選んでもよい。多く取れる手を選ぶ決まりはない）
 * - 取ったあとに続けて取れるなら、続けて跳ぶ（連続ジャンプ）。途中でやめられない。同じ駒は2回取れない
 * - 取られた駒は、その手が終わるまで盤に残る（その上を跳ぶことも、そこへ降りることもできない）
 * - ふつうの駒が奥の端の段に着くとキングになる。ジャンプの途中で着いたときは、そこで手が終わる
 *
 * とんで来る王（flying）：キングは斜めの空きマスを何マスでも進める。取るときは、空きマスの先にある相手の駒1つを跳び越え、
 * その先に続く空きマスのどこへでも降りられる（降りた所から続けて取れるなら、続けて跳ぶ）。ふつうの駒の動きは変わらない
 */

export const SIZE = 8;
export const CELLS = 64;
export const SIZES = [8, 10];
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
// 盤の1辺（盤の配列の長さから）
export const sizeOf = (board) => Math.round(Math.sqrt(board.length));
// 1人あたりの駒の数（8×8 は12個、10×10 は20個）
export const piecesPerSide = (size = SIZE) => (size / 2 - 1) * (size / 2);
export const isPlayable = (sq, size = SIZE) => (Math.floor(sq / size) + (sq % size)) % 2 === 1;

// マスの名前。sqName・sqOf は 8×8 用（.map(sqName) の形で使えるように引数は1つ）。大きさを渡すときは squareName・squareOf
export const squareName = (sq, size) => `${'abcdefghij'[sq % size]}${size - Math.floor(sq / size)}`;
export const squareOf = (name, size) => (size - Number(name.slice(1))) * size + (name.charCodeAt(0) - 97);
export const sqName = (sq) => squareName(sq, SIZE);
export const sqOf = (name) => squareOf(name, SIZE);
export const pathName = (path, caps = [], size = SIZE) => path.map(sq => squareName(sq, size)).join(caps.length ? '×' : '→');

const UP = [[-1, -1], [-1, 1]];
const DOWN = [[1, -1], [1, 1]];
const ALL = [...UP, ...DOWN];
// 駒の動く向き（行の増え方・列の増え方）
export const dirsOf = (piece) => (isKing(piece) ? ALL : colorOfPiece(piece) === RED ? UP : DOWN);
// 成る段（赤は上の端、白は下の端）
export const kingRow = (color, size = SIZE) => (color === RED ? 0 : size - 1);

export function initialBoard(size = SIZE) {
    if (!SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
    const board = Array(size * size).fill(EMPTY);
    const rows = size / 2 - 1;      // 1人が並べる段の数（8×8 は3、10×10 は4）
    for (let sq = 0; sq < board.length; sq++) {
        if (!isPlayable(sq, size)) continue;
        const r = Math.floor(sq / size);
        if (r < rows) board[sq] = WHITE_MAN;
        else if (r >= size - rows) board[sq] = RED_MAN;
    }
    return board;
}

// 出だしのランダム：最初の配置から、何手か（8×8 は4手、10×10 は6手）を無作為に進めた局面
// 大会で使われる「3手くじ」と同じ考え方。駒の数は変わらず、手番の側にすぐ取れる手がない局面だけにする
export const RANDOM_PLIES = { 8: 4, 10: 6 };
export function randomOpeningBoard(size, random) {
    for (;;) {
        let board = initialBoard(size);
        let color = RED;
        let ply = 0;
        for (; ply < RANDOM_PLIES[size]; ply++) {
            const moves = legalMoves(board, color);
            if (!moves.length || moves[0].caps.length) break;
            board = applyMove(board, moves[Math.floor(random() * moves.length)]);
            color = other(color);
        }
        if (ply === RANDOM_PLIES[size] && !legalMoves(board, color)[0]?.caps.length) return board;
    }
}

const inside = (r, c, size) => r >= 0 && r < size && c >= 0 && c < size;

// from から続けて取れる手を集める。caps は取った駒のマス（その手が終わるまで盤に残る）、origin は動かす駒の元のマス（空いたものとして扱う）
function collectJumps(board, size, origin, piece, from, path, caps, out, flying) {
    const color = colorOfPiece(piece);
    let extended = false;
    for (const [dr, dc] of dirsOf(piece)) {
        const r = Math.floor(from / size);
        const c = from % size;
        const far = flying && isKing(piece);
        let k = 1;
        // とんで来る王は、空きマス（動かす駒の元のマスを含む）の先の駒を探す
        const open = (sq) => board[sq] === EMPTY || sq === origin;
        while (far && inside(r + k * dr, c + k * dc, size) && open((r + k * dr) * size + c + k * dc)) k++;
        if (!inside(r + (k + 1) * dr, c + (k + 1) * dc, size)) continue;
        const over = (r + k * dr) * size + c + k * dc;
        if (colorOfPiece(board[over]) !== other(color) || caps.includes(over)) continue;
        for (let j = k + 1; inside(r + j * dr, c + j * dc, size); j++) {
            const land = (r + j * dr) * size + c + j * dc;
            if (!open(land)) break;
            extended = true;
            const nextCaps = [...caps, over];
            const nextPath = [...path, land];
            if (!isKing(piece) && Math.floor(land / size) === kingRow(color, size)) {
                // 成る段に着いたら、そこで手が終わる
                out.push({ path: nextPath, caps: nextCaps, promote: true });
            } else {
                collectJumps(board, size, origin, piece, land, nextPath, nextCaps, out, flying);
            }
            if (!far) break;
        }
    }
    if (!extended && caps.length) out.push({ path, caps, promote: false });
}

// color の手番で指せる手。{ path: [元のマス, 着くマス…], caps: [取る駒のマス…], promote: 成るか }。取れる手があれば、取る手だけ
export function legalMoves(board, color, flying = false) {
    const size = sizeOf(board);
    const jumps = [];
    const steps = [];
    for (let sq = 0; sq < board.length; sq++) {
        const piece = board[sq];
        if (colorOfPiece(piece) !== color) continue;
        collectJumps(board, size, sq, piece, sq, [sq], [], jumps, flying);
        if (jumps.length) continue;
        const r = Math.floor(sq / size);
        const c = sq % size;
        for (const [dr, dc] of dirsOf(piece)) {
            for (let k = 1; inside(r + k * dr, c + k * dc, size); k++) {
                const to = (r + k * dr) * size + c + k * dc;
                if (board[to] !== EMPTY) break;
                steps.push({ path: [sq, to], caps: [], promote: !isKing(piece) && r + k * dr === kingRow(color, size) });
                if (!flying || !isKing(piece)) break;
            }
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
