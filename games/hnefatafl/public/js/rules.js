/**
 * 盤と、駒の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は n×n（n は 7・9・11。7×7 はブランドゥブの並び）。マスの番号は r*n+c（r は上から、c は左から）。中央が「玉座」、4つの隅が「角」
 * 駒：0 空き／1 攻め手／2 守り手／3 王（王は守り手の側）。陣営（side）：1 攻め手／2 守り手
 * 攻め手の席は attackerSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダム）。攻め手が先手
 *
 * 動き：駒は縦か横に、空いているマスをいくらでも進める（飛び越えない）。玉座と角に止まれるのは王だけ。
 *       玉座が空いているとき、王以外もそこを通り抜けられる（止まれない）。角は盤の隅なので通り抜けるものはない
 * 取り（王以外の駒）：動かした駒と、同じ陣営の駒（王も数える）で、相手の駒を縦か横から挟むと取れる。自分から挟まれる場所へ入っても取られない
 *       空の玉座と角は、どちらの陣営にとっても敵のマスとして挟みに使える（王が玉座にいるときは、王が味方の駒として数えられる）
 * 丸腰の王（unarmed。選べる決まり）：王は取りに加わらない。王が動いても何も取れず、味方が挟むときの相手側の駒にもならない
 *       （角と空の玉座は、これまでどおり挟みに使える）。王の取られ方と勝ち負けは同じ
 * 王の取り：攻め手が動かした駒が王の隣に着き、王の上下左右の4つがすべて「攻め手の駒・空の玉座・角・盤の外」になったときだけ取れる。
 *       盤の端は壁として数える（端の王は3方向、角の隣は残りの方向を囲まれたとき）。王が自分から囲まれた場所に入っても取られない
 *       7×7（ブランドゥブ）だけは、玉座の外の王は、ほかの駒と同じく2方向の挟み（角・空の玉座も相手になる）で取れる。玉座の王は4方向
 * 勝ち：王が4つの角のどれかに着いたら守り手の勝ち。王を取ったら攻め手の勝ち。動かせる駒が1つもない側は負け
 * 引き分け：同じ局面（手番も同じ）が3回出たとき、または MAX_PLY 手に達したとき
 */

export const SIZES = [7, 9, 11];
export const DEFAULT_SIZE = 11;
export const MAX_PLY = 300;

export const EMPTY = 0;
export const ATTACKER = 1;
export const DEFENDER = 2;
export const KING = 3;
// 陣営
export const ATK = 1;
export const DEF = 2;

export const normalizeSize = (size) => (SIZES.includes(Number(size)) ? Number(size) : DEFAULT_SIZE);
export const sideOfSeat = (seat, attackerSeat = 0) => (seat === attackerSeat ? ATK : DEF);
export const sideOfPiece = (piece) => (piece === ATTACKER ? ATK : DEF);
export const otherSide = (side) => 3 - side;
export const SIDE_NAME = { 1: '攻め手', 2: '守り手' };

export const rowOf = (sq, n) => Math.floor(sq / n);
export const colOf = (sq, n) => sq % n;
export const cellOf = (row, col, n) => row * n + col;
export const throneOf = (n) => ((n - 1) / 2) * n + (n - 1) / 2;
export const cornersOf = (n) => [0, n - 1, n * (n - 1), n * n - 1];
export const isCorner = (sq, n) => cornersOf(n).includes(sq);

// 4方向（上・下・左・右）
export const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

// 始めの並び（王は中央。守り手は十字に、攻め手は各辺の中ほどに T の字に並ぶ）
export function startBoard(n) {
    const b = Array(n * n).fill(EMPTY);
    const m = (n - 1) / 2;
    const put = (r, c, v) => { b[cellOf(r, c, n)] = v; };
    put(m, m, KING);
    const arm = n === 7 ? 1 : 2;     // 守り手の十字の腕の長さ（王の外側へ）
    for (let k = 1; k <= arm; k++) {
        put(m - k, m, DEFENDER);
        put(m + k, m, DEFENDER);
        put(m, m - k, DEFENDER);
        put(m, m + k, DEFENDER);
    }
    if (n === 11) {
        // 11×11：守り手12（十字の腕 2 本分＋斜め4）
        put(m - 1, m - 1, DEFENDER);
        put(m - 1, m + 1, DEFENDER);
        put(m + 1, m - 1, DEFENDER);
        put(m + 1, m + 1, DEFENDER);
    }
    // 攻め手：各辺の中ほどに並べ、辺の内側に1つ（7×7 は、辺の中央と内側の2つずつ）
    const half = n === 11 ? 2 : n === 9 ? 1 : 0;      // 辺の中央から左右へ並べる数
    for (let k = -half; k <= half; k++) {
        put(0, m + k, ATTACKER);
        put(n - 1, m + k, ATTACKER);
        put(m + k, 0, ATTACKER);
        put(m + k, n - 1, ATTACKER);
    }
    put(1, m, ATTACKER);
    put(n - 2, m, ATTACKER);
    put(m, 1, ATTACKER);
    put(m, n - 2, ATTACKER);
    return b;
}

// 「C2」のような呼び名（列は A〜、行は下の端を 1 とする）
export const coordName = (sq, n) => `${'ABCDEFGHIJK'[colOf(sq, n)]}${n - rowOf(sq, n)}`;

// その陣営の駒か
export const isOwn = (piece, side) => piece !== EMPTY && sideOfPiece(piece) === side;

// 駒 from（その陣営の駒）の動き先。玉座と角は王だけが止まれる。空の玉座は王以外も通り抜けられる
export function destinationsFrom(board, n, from) {
    const piece = board[from];
    const list = [];
    if (!piece) return list;
    const throne = throneOf(n);
    const r0 = rowOf(from, n);
    const c0 = colOf(from, n);
    for (const [dr, dc] of DIRS) {
        let r = r0 + dr;
        let c = c0 + dc;
        while (r >= 0 && r < n && c >= 0 && c < n) {
            const to = cellOf(r, c, n);
            if (board[to] !== EMPTY) break;
            const restricted = to === throne || isCorner(to, n);
            if (piece === KING || !restricted) list.push(to);
            r += dr;
            c += dc;
        }
    }
    return list;
}

// 駒 from が to へ動けない理由（動けないマスを押したときの知らせ）
export function blockedReason(board, n, from, to) {
    const dr = rowOf(to, n) - rowOf(from, n);
    const dc = colOf(to, n) - colOf(from, n);
    if (dr && dc) return '縦か横にだけ動けます';
    const step = Math.sign(dr) * n + Math.sign(dc);
    for (let sq = from + step; step && sq !== to; sq += step) {
        if (board[sq] !== EMPTY) return '駒は飛び越せません';
    }
    if (board[from] !== KING && (to === throneOf(n) || isCorner(to, n))) return '角と玉座に止まれるのは王だけです';
    return 'そのマスへは動かせません';
}

// 駒を from から to へ動かしたときに取れる相手の駒（マスの並び）。盤は変えない
export function capturesOf(board, n, from, to, unarmed = false) {
    const piece = board[from];
    if (unarmed && piece === KING) return [];
    const side = sideOfPiece(piece);
    const throne = throneOf(n);
    const r = rowOf(to, n);
    const c = colOf(to, n);
    const out = [];
    for (const [dr, dc] of DIRS) {
        const xr = r + dr;
        const xc = c + dc;
        if (xr < 0 || xr >= n || xc < 0 || xc >= n) continue;
        const x = cellOf(xr, xc, n);
        const v = board[x];
        // 取れるのは、相手の王でない駒
        if (v === EMPTY || v === KING || sideOfPiece(v) === side) continue;
        const yr = xr + dr;
        const yc = xc + dc;
        if (yr < 0 || yr >= n || yc < 0 || yc >= n) continue;
        const y = cellOf(yr, yc, n);
        // 動かす前のマス from は、動かした後は空き（挟む線上には来ないが、念のため）
        const w = y === from ? EMPTY : board[y];
        const anvil = (isOwn(w, side) && !(unarmed && w === KING)) || isCorner(y, n) || (y === throne && w === EMPTY);
        if (anvil) out.push(x);
    }
    return out;
}

// 攻め手が to に動かした直後、王が取られているか（王の4方向がすべて、攻め手・空の玉座・角・盤の外）
export function kingCaptured(board, n, kingSq, lastTo) {
    if (kingSq < 0) return false;
    const kr = rowOf(kingSq, n);
    const kc = colOf(kingSq, n);
    if (Math.abs(rowOf(lastTo, n) - kr) + Math.abs(colOf(lastTo, n) - kc) !== 1) return false;
    const throne = throneOf(n);
    // 7×7：玉座の外の王は、ほかの駒と同じく2方向の挟みで取れる
    if (n === 7 && kingSq !== throne) {
        const r = 2 * kr - rowOf(lastTo, n);
        const c = 2 * kc - colOf(lastTo, n);
        if (r < 0 || r >= n || c < 0 || c >= n) return false;
        const sq = cellOf(r, c, n);
        return board[sq] === ATTACKER || (board[sq] === EMPTY && (sq === throne || isCorner(sq, n)));
    }
    for (const [dr, dc] of DIRS) {
        const r = kr + dr;
        const c = kc + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const sq = cellOf(r, c, n);
        const v = board[sq];
        if (v === ATTACKER) continue;
        if (v === EMPTY && (sq === throne || isCorner(sq, n))) continue;
        return false;
    }
    return true;
}

export function kingSquare(board) {
    return board.indexOf(KING);
}

// side の動けるすべての手 [{ from, to, capture（取れる駒の数） }]
export function legalMoves(board, n, side, unarmed = false) {
    const list = [];
    for (let from = 0; from < board.length; from++) {
        if (!isOwn(board[from], side)) continue;
        for (const to of destinationsFrom(board, n, from)) {
            list.push({ from, to, capture: capturesOf(board, n, from, to, unarmed).length });
        }
    }
    return list;
}

export function movesFrom(board, n, side, from, unarmed = false) {
    if (!isOwn(board[from], side)) return [];
    return destinationsFrom(board, n, from).map(to => ({ from, to, capture: capturesOf(board, n, from, to, unarmed).length }));
}

export function countPieces(board) {
    let attackers = 0;
    let defenders = 0;
    board.forEach(s => {
        if (s === ATTACKER) attackers++;
        else if (s === DEFENDER) defenders++;
    });
    return { attackers, defenders };
}

// 局面の印（盤と手番から作る32ビットの整数。同じ局面かの判定に使う）
const ZOBRIST = (() => {
    const table = [];
    let s = 0x2545F491;
    for (let i = 0; i < 121 * 4 + 2; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        table.push(s ^ Math.imul(s >>> 15, 0x2c1b3c6d));
    }
    return table;
})();

export function positionHash(board, side) {
    let h = side === DEF ? ZOBRIST[121 * 4] : ZOBRIST[121 * 4 + 1];
    for (let i = 0; i < board.length; i++) {
        const v = board[i];
        if (v) h ^= ZOBRIST[i * 4 + v];
    }
    return h >>> 0;
}
