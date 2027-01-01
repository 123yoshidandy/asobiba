/**
 * 盤と、駒の動きの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js から、ここの低い層の関数を使う）
 *
 * 盤は 9 列×10 行の交点（駒は交点に置く）。マスの番号は r*9+c（r は上から 0〜9、c は左から 0〜8）
 * 赤は下側（r=5〜9）から始めて上（r が減る向き）へ、黒は上側（r=0〜4）から始めて下へ進む。赤が先手
 * 河は r=4 と r=5 のあいだ。九宮は列 3〜5 の、黒が r=0〜2・赤が r=7〜9
 * 駒の番号：0 は空き。type | (side << 3)（type は下の KING〜PAWN、side は RED=0・BLACK=1）
 *
 * 動き
 *   帥/将  九宮の中を縦横に1マス。2つの将は、間に駒がないまま同じ筋で向き合ってはいけない（向き合う手は指せない）
 *   仕/士  九宮の中を斜めに1マス
 *   相/象  斜めに2マス（田の字）。河を渡れない。間の点（象の目）に駒があると動けない
 *   馬     縦横に1マス、そこから斜めに1マス（日の字）。最初の1マス（馬の足）に駒があると、その向きには動けない
 *   車     縦横にいくらでも。駒を飛び越せない
 *   炮/砲  動きは車と同じ。取るときだけ、間にちょうど1つ駒（相手でも味方でも）を挟んで飛び越す
 *   兵/卒  前に1マス。河を渡ったあとは、横にも1マス。後ろには戻れない
 * 伏せ駒（hidden を渡すとき）：hidden[マス] が 1 の駒は伏せ駒で、ここでの種類はその場所の駒（中身は game.js だけが持つ）。
 *   表の仕・相は、九宮と河の制限がない
 *
 * 自分の将が王手（取られる状態）のままになる手は指せない。動ける手がなくなった側は負け（詰みも、動ける手がないステイルメイトも）
 */

export const COLS = 9;
export const ROWS = 10;
export const CELLS = COLS * ROWS;
export const RED = 0;
export const BLACK = 1;
export const KING = 1;
export const ADVISOR = 2;
export const ELEPHANT = 3;
export const HORSE = 4;
export const ROOK = 5;
export const CANNON = 6;
export const PAWN = 7;

export const piece = (type, side) => type | (side << 3);
export const typeOf = (p) => p & 7;
export const sideOf = (p) => p >> 3; // p が 0（空き）のときは使わない
export const other = (side) => 1 - side;

export const rowOf = (sq) => Math.floor(sq / COLS);
export const colOf = (sq) => sq % COLS;
export const cellOf = (row, col) => row * COLS + col;

// 駒の字（赤：帥仕相馬車炮兵／黒：将士象馬車砲卒）
export const PIECE_CHARS = {
    [RED]: ['', '帥', '仕', '相', '馬', '車', '炮', '兵'],
    [BLACK]: ['', '将', '士', '象', '馬', '車', '砲', '卒']
};
export const pieceChar = (p) => PIECE_CHARS[sideOf(p)][typeOf(p)];
export const SIDE_NAME = { [RED]: '赤', [BLACK]: '黒' };

// 「e4」のような呼び名（列は左から a〜i、行は赤の側の端を 1 とする）
export const coordName = (sq) => `${'abcdefghi'[colOf(sq)]}${ROWS - rowOf(sq)}`;

export function startBoard() {
    const board = Array(CELLS).fill(0);
    const back = [ROOK, HORSE, ELEPHANT, ADVISOR, KING, ADVISOR, ELEPHANT, HORSE, ROOK];
    for (let c = 0; c < COLS; c++) {
        board[cellOf(0, c)] = piece(back[c], BLACK);
        board[cellOf(9, c)] = piece(back[c], RED);
    }
    for (const c of [1, 7]) {
        board[cellOf(2, c)] = piece(CANNON, BLACK);
        board[cellOf(7, c)] = piece(CANNON, RED);
    }
    for (const c of [0, 2, 4, 6, 8]) {
        board[cellOf(3, c)] = piece(PAWN, BLACK);
        board[cellOf(6, c)] = piece(PAWN, RED);
    }
    return board;
}

// 盤の局面を表す文字列（千日手の数え上げに使う。手番も含める）
export const positionKey = (board, side) => String.fromCharCode(...board.map(p => 48 + p)) + side;

// ---- 動きの表（盤の形だけで決まるので、最初に1回作る） ----

const inBoard = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
const inPalace = (r, c) => c >= 3 && c <= 5 && ((r >= 0 && r <= 2) || (r >= 7 && r <= 9));
const samePalace = (r1, r2) => (r1 <= 2) === (r2 <= 2);
const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]]; // 上・下・左・右（0・1 が縦）
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

const RAYS = [];       // RAYS[sq][向き] = その向きのマスを近い順に並べたもの
const KING_MOVES = [];
const ADVISOR_MOVES = [];
const ELEPHANT_MOVES = []; // { eye, to }
const HORSE_MOVES = [];    // { leg, to }
const HORSE_ATTACKERS = []; // HORSE_ATTACKERS[to] = { from, leg }（from の馬が leg を足にして to へ動ける）
for (let sq = 0; sq < CELLS; sq++) {
    RAYS.push([]);
    KING_MOVES.push([]);
    ADVISOR_MOVES.push([]);
    ELEPHANT_MOVES.push([]);
    HORSE_MOVES.push([]);
    HORSE_ATTACKERS.push([]);
}
for (let sq = 0; sq < CELLS; sq++) {
    const r = rowOf(sq);
    const c = colOf(sq);
    for (const [dr, dc] of ORTH) {
        const ray = [];
        for (let rr = r + dr, cc = c + dc; inBoard(rr, cc); rr += dr, cc += dc) ray.push(cellOf(rr, cc));
        RAYS[sq].push(ray);
        if (inPalace(r, c) && inPalace(r + dr, c + dc) && samePalace(r, r + dr)) KING_MOVES[sq].push(cellOf(r + dr, c + dc));
        // 馬：足は最初の1マス、行き先はそこから斜め前後の2つ
        const lr = r + dr;
        const lc = c + dc;
        if (!inBoard(lr, lc)) continue;
        const sides = dr !== 0 ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
        for (const [sr, sc] of sides) {
            const tr = lr + dr + sr;
            const tc = lc + dc + sc;
            if (inBoard(tr, tc)) {
                HORSE_MOVES[sq].push({ leg: cellOf(lr, lc), to: cellOf(tr, tc) });
                HORSE_ATTACKERS[cellOf(tr, tc)].push({ from: sq, leg: cellOf(lr, lc) });
            }
        }
    }
    for (const [dr, dc] of DIAG) {
        if (inPalace(r, c) && inPalace(r + dr, c + dc) && samePalace(r, r + dr)) ADVISOR_MOVES[sq].push(cellOf(r + dr, c + dc));
        if (inBoard(r + 2 * dr, c + 2 * dc)) ELEPHANT_MOVES[sq].push({ eye: cellOf(r + dr, c + dc), to: cellOf(r + 2 * dr, c + 2 * dc) });
    }
}

// 表になった仕（伏せ駒の遊び方）：斜めに1マス、どこでも
const FREE_ADVISOR_MOVES = Array.from({ length: CELLS }, (_, sq) => DIAG
    .map(([dr, dc]) => [rowOf(sq) + dr, colOf(sq) + dc])
    .filter(([r, c]) => inBoard(r, c))
    .map(([r, c]) => cellOf(r, c)));

// その側の駒が、河を渡った（相手の陣地に入った）行か
export const crossedRiver = (side, row) => (side === RED ? row <= 4 : row >= 5);
// その側の兵が前へ進むときの、マス番号の増分
export const forwardStep = (side) => (side === RED ? -COLS : COLS);

// from の駒の、規則どおりの動き先（自分の将が取られるかは見ない）を out に足す
export function pseudoMovesFrom(board, from, out, hidden = null) {
    const p = board[from];
    if (!p) return out;
    const side = p >> 3;
    switch (p & 7) {
        case KING:
            for (const to of KING_MOVES[from]) if (!board[to] || (board[to] >> 3) !== side) out.push(to);
            break;
        case ADVISOR:
            for (const to of hidden && !hidden[from] ? FREE_ADVISOR_MOVES[from] : ADVISOR_MOVES[from]) if (!board[to] || (board[to] >> 3) !== side) out.push(to);
            break;
        case ELEPHANT:
            for (const { eye, to } of ELEPHANT_MOVES[from]) {
                if (board[eye]) continue;
                // 河を渡れない：赤は r>=5、黒は r<=4 のまま
                if ((!hidden || hidden[from]) && (side === RED ? to < 45 : to >= 45)) continue;
                if (!board[to] || (board[to] >> 3) !== side) out.push(to);
            }
            break;
        case HORSE:
            for (const { leg, to } of HORSE_MOVES[from]) {
                if (board[leg]) continue;
                if (!board[to] || (board[to] >> 3) !== side) out.push(to);
            }
            break;
        case ROOK:
            for (const ray of RAYS[from]) {
                for (const to of ray) {
                    const q = board[to];
                    if (!q) out.push(to);
                    else {
                        if ((q >> 3) !== side) out.push(to);
                        break;
                    }
                }
            }
            break;
        case CANNON:
            for (const ray of RAYS[from]) {
                let screen = false;
                for (const to of ray) {
                    const q = board[to];
                    if (!screen) {
                        if (!q) out.push(to);
                        else screen = true;
                    } else if (q) {
                        if ((q >> 3) !== side) out.push(to);
                        break;
                    }
                }
            }
            break;
        case PAWN: {
            const r = rowOf(from);
            const c = colOf(from);
            const ahead = from + forwardStep(side);
            if (ahead >= 0 && ahead < CELLS && (!board[ahead] || (board[ahead] >> 3) !== side)) out.push(ahead);
            if (crossedRiver(side, r)) {
                for (const dc of [-1, 1]) {
                    if (c + dc < 0 || c + dc >= COLS) continue;
                    const to = from + dc;
                    if (!board[to] || (board[to] >> 3) !== side) out.push(to);
                }
            }
            break;
        }
        default:
    }
    return out;
}

// pseudoMovesFrom のうち、相手の駒がある行き先だけを、同じ順で out の先頭から書き、数を返す（CPU の読み用）
export function captureTargets(board, from, out, hidden = null) {
    const p = board[from];
    const side = p >> 3;
    let n = 0;
    switch (p & 7) {
        case KING:
        case ADVISOR: {
            const list = (p & 7) === KING ? KING_MOVES[from] : hidden && !hidden[from] ? FREE_ADVISOR_MOVES[from] : ADVISOR_MOVES[from];
            for (let i = 0; i < list.length; i++) {
                const to = list[i];
                if (board[to] && (board[to] >> 3) !== side) out[n++] = to;
            }
            break;
        }
        case ELEPHANT: {
            const list = ELEPHANT_MOVES[from];
            for (let i = 0; i < list.length; i++) {
                const { eye, to } = list[i];
                if (!board[to] || (board[to] >> 3) === side || board[eye]) continue;
                if ((!hidden || hidden[from]) && (side === RED ? to < 45 : to >= 45)) continue;
                out[n++] = to;
            }
            break;
        }
        case HORSE: {
            const list = HORSE_MOVES[from];
            for (let i = 0; i < list.length; i++) {
                const { leg, to } = list[i];
                if (board[to] && (board[to] >> 3) !== side && !board[leg]) out[n++] = to;
            }
            break;
        }
        case ROOK:
        case CANNON: {
            const cannon = (p & 7) === CANNON;
            const rays = RAYS[from];
            for (let d = 0; d < 4; d++) {
                const ray = rays[d];
                let i = 0;
                while (i < ray.length && !board[ray[i]]) i++;
                // 炮は、1つ目の駒を台にして、その先の駒を取る
                if (cannon) {
                    i++;
                    while (i < ray.length && !board[ray[i]]) i++;
                }
                if (i < ray.length && (board[ray[i]] >> 3) !== side) out[n++] = ray[i];
            }
            break;
        }
        case PAWN: {
            const r = rowOf(from);
            const c = colOf(from);
            const ahead = from + forwardStep(side);
            if (ahead >= 0 && ahead < CELLS && board[ahead] && (board[ahead] >> 3) !== side) out[n++] = ahead;
            if (crossedRiver(side, r)) {
                if (c > 0 && board[from - 1] && (board[from - 1] >> 3) !== side) out[n++] = from - 1;
                if (c < COLS - 1 && board[from + 1] && (board[from + 1] >> 3) !== side) out[n++] = from + 1;
            }
            break;
        }
        default:
    }
    return n;
}

// 九宮のマス（上の行から。[RED の側, BLACK の側]）。CPU の読みが何度も引くので、作り置きする
const PALACE_CELLS = [[7, 8, 9], [0, 1, 2]].map(rows => rows.flatMap(r => [3, 4, 5].map(c => cellOf(r, c))));

// side の将のマス（なければ -1）
export function kingSquare(board, side) {
    const target = piece(KING, side);
    const cells = PALACE_CELLS[side];
    for (let i = 0; i < cells.length; i++) if (board[cells[i]] === target) return cells[i];
    return -1;
}

// 王手の判定は CPU の読みが何度も呼ぶので、向きのマスと馬の利き元を、数の並びにしておく
// RAY_FROM[マス * 4 + 向き] から RAY_FROM[その次] の手前までが、その向きのマス（近い順）
const RAY_FROM = new Int16Array(CELLS * 4 + 1);
const RAY_CELLS = Uint8Array.from(RAYS.flatMap((rays, sq) => rays.flatMap((ray, d) => {
    RAY_FROM[sq * 4 + d + 1] = ray.length;
    return ray;
})));
for (let i = 1; i < RAY_FROM.length; i++) RAY_FROM[i] += RAY_FROM[i - 1];
// HORSES[HORSE_FROM[将のマス]] から次の手前まで：馬のマス * 128 + 足のマス
const HORSE_FROM = new Int16Array(CELLS + 1);
const HORSES = Int16Array.from(HORSE_ATTACKERS.flatMap((list, sq) => {
    HORSE_FROM[sq + 1] = HORSE_FROM[sq] + list.length;
    return list.map(({ from, leg }) => from * 128 + leg);
}));

// side の将が王手（相手の駒に取られる状態。2つの将の向き合いも含む）か
// free：伏せ駒の遊び方（表の仕・相も将を狙える。伏せ駒の仕・相は、相手の九宮に届かない）
export function inCheck(board, side, free = false) {
    return attacked(board, side, kingSquare(board, side), free);
}

// inCheck の、将のマス ks が分かっているとき用（将がなければ -1）
export function attacked(board, side, ks, free = false) {
    if (ks < 0) return true;
    const enemy = 1 - side;
    // 車・将の向き合い（縦だけ）・炮
    for (let d = 0; d < 4; d++) {
        let screen = false;
        for (let i = RAY_FROM[ks * 4 + d], end = RAY_FROM[ks * 4 + d + 1]; i < end; i++) {
            const q = board[RAY_CELLS[i]];
            if (!q) continue;
            if (!screen) {
                if ((q >> 3) === enemy) {
                    const t = q & 7;
                    if (t === ROOK || (t === KING && d < 2)) return true;
                }
                screen = true;
            } else {
                if ((q >> 3) === enemy && (q & 7) === CANNON) return true;
                break;
            }
        }
    }
    // 馬（足が空いているとき）
    const horse = piece(HORSE, enemy);
    for (let i = HORSE_FROM[ks], end = HORSE_FROM[ks + 1]; i < end; i++) if (board[HORSES[i] >> 7] === horse && !board[HORSES[i] & 127]) return true;
    if (free) {
        const advisor = piece(ADVISOR, enemy);
        for (const from of FREE_ADVISOR_MOVES[ks]) if (board[from] === advisor) return true;
        const elephant = piece(ELEPHANT, enemy);
        for (const { eye, to } of ELEPHANT_MOVES[ks]) if (board[to] === elephant && !board[eye]) return true;
    }
    // 兵：前から、または横から（将は九宮にいるので、相手の兵から見て河を渡った側にいる）
    const pawn = piece(PAWN, enemy);
    const front = ks - forwardStep(enemy);
    if (front >= 0 && front < CELLS && board[front] === pawn) return true;
    const c = colOf(ks);
    if (c > 0 && board[ks - 1] === pawn) return true;
    if (c < COLS - 1 && board[ks + 1] === pawn) return true;
    return false;
}

// from の駒の、指せる手（自分の将が王手のままにならない手だけ）。[{ from, to, capture }]（capture は取る駒の番号、取らなければ 0）
export function legalMovesFrom(board, from, hidden = null) {
    const p = board[from];
    if (!p) return [];
    const side = p >> 3;
    const list = [];
    for (const to of pseudoMovesFrom(board, from, [], hidden)) {
        const taken = board[to];
        board[to] = p;
        board[from] = 0;
        const safe = !inCheck(board, side, Boolean(hidden));
        board[from] = p;
        board[to] = taken;
        if (safe) list.push({ from, to, capture: taken });
    }
    return list;
}

// side の指せるすべての手
export function legalMoves(board, side, hidden = null) {
    const list = [];
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (p && (p >> 3) === side) list.push(...legalMovesFrom(board, sq, hidden));
    }
    return list;
}

// side に指せる手が1つでもあるか
export function hasLegalMove(board, side, hidden = null) {
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (p && (p >> 3) === side && legalMovesFrom(board, sq, hidden).length) return true;
    }
    return false;
}

// 駒の数（種類ごと）。{ [side]: { [type]: 個数 } }
export function countPieces(board) {
    const counts = { [RED]: {}, [BLACK]: {} };
    for (const p of board) if (p) counts[p >> 3][p & 7] = (counts[p >> 3][p & 7] ?? 0) + 1;
    return counts;
}
