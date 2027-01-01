/**
 * 盤と、駒の動きの判定（DOM に依存しない。ゲーム・画面・テスト・CPU の読みで共通に使う）
 *
 * 盤は 9 列×10 行の交点（駒は交点に置く）。マスの番号は r*9+c（r は上から 0〜9、c は左から 0〜8）
 * 楚（side=CHO）は下側（r=6〜9）から始めて上へ、漢（side=HAN）は上側（r=0〜3）から始めて下へ進む。楚が先手。河はない
 * 宮は列 3〜5 の、漢が r=0〜2・楚が r=7〜9。宮の中には斜めの線があり、王・士・車・砲・兵はその線に沿って斜めに動ける
 * 駒の番号：0 は空き。type | (side << 3)（type は下の KING〜PAWN）
 *
 * 動き
 *   楚/漢（王）・士 宮の中を、線に沿って1歩（縦・横、斜めの線がある所は斜め）
 *   車   縦横にいくらでも。宮の中では斜めの線の上も進める
 *   砲   縦横（宮の中は斜めの線も）に、間の駒をちょうど1つ跳び越えて、その先の空き点へ進むか相手の駒を取る。
 *        砲は跳び越せない（台にできない）し、取れない
 *   馬   縦横に1歩、そこから斜め前に1歩。1歩目の点に駒があると、その向きには動けない
 *   象   縦横に1歩、そこから斜め前に2歩。途中の2点のどちらに駒があっても、その向きには動けない
 *   卒/兵 前か横に1歩。宮の中では、斜めの線に沿って前へも進める。後ろには戻れない
 */

export const COLS = 9;
export const ROWS = 10;
export const CELLS = COLS * ROWS;
export const CHO = 0;
export const HAN = 1;
export const KING = 1;
export const GUARD = 2;
export const ELEPHANT = 3;
export const HORSE = 4;
export const CHARIOT = 5;
export const CANNON = 6;
export const PAWN = 7;

export const piece = (type, side) => type | (side << 3);
export const typeOf = (p) => p & 7;
export const sideOf = (p) => p >> 3; // p が 0（空き）のときは使わない

export const rowOf = (sq) => Math.floor(sq / COLS);
export const colOf = (sq) => sq % COLS;
export const cellOf = (row, col) => row * COLS + col;

export const PIECE_CHARS = {
    [CHO]: ['', '楚', '士', '象', '馬', '車', '砲', '卒'],
    [HAN]: ['', '漢', '士', '象', '馬', '車', '砲', '兵']
};
export const pieceChar = (p) => PIECE_CHARS[sideOf(p)][typeOf(p)];
export const SIDE_NAME = { [CHO]: '楚', [HAN]: '漢' };
export const PIECE_NAMES = ['', '王', '士', '象', '馬', '車', '砲', '卒・兵'];
export const PIECE_MOVES_TEXT = [
    '',
    '王：宮の中を、線に沿って1歩',
    '士：宮の中を、線に沿って1歩',
    '象：縦横に1歩、そこから斜めに2歩（途中の駒で止まる）',
    '馬：縦横に1歩、そこから斜めに1歩（1歩目の駒で止まる）',
    '車：縦横に何マスでも（宮の中は斜めの線も）',
    '砲：駒を1つ跳び越えて動き、取る（砲は跳べず、取れない）',
    '卒・兵：前か横に1歩（宮の中は斜め前も）'
];

// 駒の点（終わりを点で決めるとき）。漢は後手の分 1.5 点を足す
export const POINTS = [0, 0, 3, 3, 5, 13, 7, 2];
export const HAN_BONUS = 1.5;

export function pointsOf(board) {
    const total = [0, HAN_BONUS];
    for (const p of board) if (p) total[p >> 3] += POINTS[p & 7];
    return total;
}

// 馬と象の並び：自分から見て左から右に、左の組（b・c の点）と右の組（g・h の点）の順。H=馬・E=象
export const FORMATIONS = ['HEEH', 'EHHE', 'HEHE', 'EHEH'];
export const formationText = (i) => [...FORMATIONS[i]].map(ch => (ch === 'H' ? '馬' : '象')).join('');
const FORMATION_COLUMNS = [1, 2, 6, 7];

// side の自分から見て k 列目の、盤の列
const ownColumn = (side, k) => (side === CHO ? k : COLS - 1 - k);

// 馬と象を、side の並び formation で置く
export function placeFormation(board, side, formation) {
    const row = side === CHO ? 9 : 0;
    [...FORMATIONS[formation]].forEach((ch, i) => {
        board[cellOf(row, ownColumn(side, FORMATION_COLUMNS[i]))] = piece(ch === 'H' ? HORSE : ELEPHANT, side);
    });
    return board;
}

// 始めの並び。馬と象の点は空けておく（formations を渡すとそこも置く：[楚の並び, 漢の並び]）
export function startBoard(formations = [null, null]) {
    const board = Array(CELLS).fill(0);
    for (const side of [CHO, HAN]) {
        const back = side === CHO ? 9 : 0;
        const forward = side === CHO ? -1 : 1;
        board[cellOf(back, 0)] = board[cellOf(back, 8)] = piece(CHARIOT, side);
        board[cellOf(back, 3)] = board[cellOf(back, 5)] = piece(GUARD, side);
        board[cellOf(back + forward, 4)] = piece(KING, side);
        for (const c of [1, 7]) board[cellOf(back + forward * 2, c)] = piece(CANNON, side);
        for (const c of [0, 2, 4, 6, 8]) board[cellOf(back + forward * 3, c)] = piece(PAWN, side);
        if (formations[side] !== null && formations[side] !== undefined) placeFormation(board, side, formations[side]);
    }
    return board;
}

// 盤の局面を表す文字列（同じ局面の数え上げ。手番も含める）
export const positionKey = (board, side) => String.fromCharCode(...board.map(p => 48 + p)) + side;

// ---- 動きの表（盤の形だけで決まるので、最初に1回作る） ----

const inBoard = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
export const inPalace = (r, c) => c >= 3 && c <= 5 && (r <= 2 || r >= 7);
const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];

const RAYS = [];          // RAYS[sq][向き] = 近い順のマス
const DIAG_RAYS = [];     // 宮の中の斜めの線（中心を通る）。[sq] = [[マス, …], …]
const STEPS = [];         // 王・士の行き先
const HORSE_MOVES = [];   // { leg, to }
const HORSE_ATTACKERS = [];
const ELEPHANT_MOVES = []; // { leg, mid, to }
const ELEPHANT_ATTACKERS = [];
for (let sq = 0; sq < CELLS; sq++) {
    for (const table of [RAYS, DIAG_RAYS, STEPS, HORSE_MOVES, HORSE_ATTACKERS, ELEPHANT_MOVES, ELEPHANT_ATTACKERS]) table.push([]);
}

for (const top of [0, 7]) {
    const center = cellOf(top + 1, 4);
    for (const [a, b] of [[cellOf(top, 3), cellOf(top + 2, 5)], [cellOf(top, 5), cellOf(top + 2, 3)]]) {
        DIAG_RAYS[a].push([center, b]);
        DIAG_RAYS[b].push([center, a]);
        DIAG_RAYS[center].push([a], [b]);
    }
}

for (let sq = 0; sq < CELLS; sq++) {
    const r = rowOf(sq);
    const c = colOf(sq);
    for (const [dr, dc] of ORTH) {
        const ray = [];
        for (let rr = r + dr, cc = c + dc; inBoard(rr, cc); rr += dr, cc += dc) ray.push(cellOf(rr, cc));
        RAYS[sq].push(ray);
        if (inPalace(r, c) && inBoard(r + dr, c + dc) && inPalace(r + dr, c + dc)) STEPS[sq].push(cellOf(r + dr, c + dc));
        const lr = r + dr;
        const lc = c + dc;
        if (!inBoard(lr, lc)) continue;
        const sides = dr !== 0 ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
        for (const [sr, sc] of sides) {
            const hr = lr + dr + sr;
            const hc = lc + dc + sc;
            if (!inBoard(hr, hc)) continue;
            const leg = cellOf(lr, lc);
            HORSE_MOVES[sq].push({ leg, to: cellOf(hr, hc) });
            HORSE_ATTACKERS[cellOf(hr, hc)].push({ from: sq, leg });
            const er = hr + dr + sr;
            const ec = hc + dc + sc;
            if (!inBoard(er, ec)) continue;
            const mid = cellOf(hr, hc);
            ELEPHANT_MOVES[sq].push({ leg, mid, to: cellOf(er, ec) });
            ELEPHANT_ATTACKERS[cellOf(er, ec)].push({ from: sq, leg, mid });
        }
    }
    for (const ray of DIAG_RAYS[sq]) STEPS[sq].push(ray[0]);
}

// その側の前へ進む行の向き
const forwardRow = (side) => (side === CHO ? -1 : 1);

// 卒・兵の行き先（盤の形だけで決まる）
const PAWN_MOVES = [[], []];
const PAWN_ATTACKERS = [[], []];
for (const side of [CHO, HAN]) {
    const f = forwardRow(side);
    for (let sq = 0; sq < CELLS; sq++) {
        PAWN_MOVES[side].push([]);
        PAWN_ATTACKERS[side].push([]);
    }
    for (let sq = 0; sq < CELLS; sq++) {
        const r = rowOf(sq);
        const c = colOf(sq);
        const list = [[r + f, c], [r, c - 1], [r, c + 1]].filter(([rr, cc]) => inBoard(rr, cc)).map(([rr, cc]) => cellOf(rr, cc));
        for (const ray of DIAG_RAYS[sq]) if (rowOf(ray[0]) === r + f) list.push(ray[0]);
        PAWN_MOVES[side][sq] = list;
        for (const to of list) PAWN_ATTACKERS[side][to].push(sq);
    }
}

// from の駒の、規則どおりの動き先（王が取られるか・王の向かい合いは見ない）を out に足す
export function pseudoMovesFrom(board, from, out) {
    const p = board[from];
    if (!p) return out;
    const side = p >> 3;
    const open = (to) => !board[to] || (board[to] >> 3) !== side;
    switch (p & 7) {
        case KING:
        case GUARD:
            for (const to of STEPS[from]) if (open(to)) out.push(to);
            break;
        case HORSE:
            for (const { leg, to } of HORSE_MOVES[from]) if (!board[leg] && open(to)) out.push(to);
            break;
        case ELEPHANT:
            for (const { leg, mid, to } of ELEPHANT_MOVES[from]) if (!board[leg] && !board[mid] && open(to)) out.push(to);
            break;
        case CHARIOT:
            for (const rays of [RAYS[from], DIAG_RAYS[from]]) {
                for (const ray of rays) {
                    for (const to of ray) {
                        const q = board[to];
                        if (!q) out.push(to);
                        else {
                            if ((q >> 3) !== side) out.push(to);
                            break;
                        }
                    }
                }
            }
            break;
        case CANNON:
            for (const rays of [RAYS[from], DIAG_RAYS[from]]) {
                for (const ray of rays) {
                    let screen = false;
                    for (const to of ray) {
                        const q = board[to];
                        if (!screen) {
                            if (!q) continue;
                            if ((q & 7) === CANNON) break;   // 砲は跳び越せない
                            screen = true;
                        } else if (!q) out.push(to);
                        else {
                            if ((q >> 3) !== side && (q & 7) !== CANNON) out.push(to);
                            break;
                        }
                    }
                }
            }
            break;
        case PAWN:
            for (const to of PAWN_MOVES[side][from]) if (open(to)) out.push(to);
            break;
        default:
    }
    return out;
}

// side の王のマス（なければ -1）
export function kingSquare(board, side) {
    const target = piece(KING, side);
    const top = side === CHO ? 7 : 0;
    for (let r = top; r <= top + 2; r++) {
        for (let c = 3; c <= 5; c++) if (board[cellOf(r, c)] === target) return cellOf(r, c);
    }
    return -1;
}

// 王手の判定と取る手は CPU の読みが何度も呼ぶので、線と利き元を数の並びにしておく
// LINE_FROM[マス] 番の線から LINE_FROM[マス + 1] 番の手前までが、そのマスから出る線（縦横、続けて宮の斜め）
// 線 i のマスは LINE_CELLS[CELL_FROM[i]] から LINE_CELLS[CELL_FROM[i + 1]] の手前まで（近い順）
const LINE_FROM = new Int16Array(CELLS + 1);
const ALL_LINES = [];
for (let sq = 0; sq < CELLS; sq++) {
    ALL_LINES.push(...RAYS[sq], ...DIAG_RAYS[sq]);
    LINE_FROM[sq + 1] = ALL_LINES.length;
}
const CELL_FROM = new Int16Array(ALL_LINES.length + 1);
ALL_LINES.forEach((ray, i) => { CELL_FROM[i + 1] = CELL_FROM[i] + ray.length; });
const LINE_CELLS = Uint8Array.from(ALL_LINES.flat());

// side の王が王手（相手の駒に取られる状態）か。王どうしの向かい合いは含まない（facing で見る）
export function inCheck(board, side) {
    return attacked(board, side, kingSquare(board, side));
}

// inCheck の、王のマス ks が分かっているとき用（王がなければ -1）
export function attacked(board, side, ks) {
    if (ks < 0) return true;
    const enemy = 1 - side;
    for (let line = LINE_FROM[ks], last = LINE_FROM[ks + 1]; line < last; line++) {
        let screen = false;
        for (let i = CELL_FROM[line], end = CELL_FROM[line + 1]; i < end; i++) {
            const q = board[LINE_CELLS[i]];
            if (!q) continue;
            if (!screen) {
                if ((q >> 3) === enemy && (q & 7) === CHARIOT) return true;
                if ((q & 7) === CANNON) break;
                screen = true;
            } else {
                if ((q >> 3) === enemy && (q & 7) === CANNON) return true;
                break;
            }
        }
    }
    const horse = piece(HORSE, enemy);
    const horses = HORSE_ATTACKERS[ks];
    for (let i = 0; i < horses.length; i++) if (board[horses[i].from] === horse && !board[horses[i].leg]) return true;
    const elephant = piece(ELEPHANT, enemy);
    const elephants = ELEPHANT_ATTACKERS[ks];
    for (let i = 0; i < elephants.length; i++) if (board[elephants[i].from] === elephant && !board[elephants[i].leg] && !board[elephants[i].mid]) return true;
    const pawn = piece(PAWN, enemy);
    const pawns = PAWN_ATTACKERS[enemy][ks];
    for (let i = 0; i < pawns.length; i++) if (board[pawns[i]] === pawn) return true;
    return false;
}

// pseudoMovesFrom のうち、相手の駒がある行き先だけを、同じ順で out の先頭から書き、数を返す（CPU の読み用）
export function captureTargets(board, from, out) {
    const p = board[from];
    const side = p >> 3;
    let n = 0;
    switch (p & 7) {
        case KING:
        case GUARD:
        case PAWN: {
            const list = (p & 7) === PAWN ? PAWN_MOVES[side][from] : STEPS[from];
            for (let i = 0; i < list.length; i++) {
                const to = list[i];
                if (board[to] && (board[to] >> 3) !== side) out[n++] = to;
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
        case ELEPHANT: {
            const list = ELEPHANT_MOVES[from];
            for (let i = 0; i < list.length; i++) {
                const { leg, mid, to } = list[i];
                if (board[to] && (board[to] >> 3) !== side && !board[leg] && !board[mid]) out[n++] = to;
            }
            break;
        }
        case CHARIOT:
        case CANNON: {
            const cannon = (p & 7) === CANNON;
            for (let line = LINE_FROM[from], last = LINE_FROM[from + 1]; line < last; line++) {
                let i = CELL_FROM[line];
                const end = CELL_FROM[line + 1];
                while (i < end && !board[LINE_CELLS[i]]) i++;
                // 砲は、1つ目の駒（砲は除く）を台にして、その先の砲でない駒を取る
                if (cannon) {
                    if (i >= end || (board[LINE_CELLS[i]] & 7) === CANNON) continue;
                    i++;
                    while (i < end && !board[LINE_CELLS[i]]) i++;
                }
                if (i >= end) continue;
                const to = LINE_CELLS[i];
                if ((board[to] >> 3) !== side && !(cannon && (board[to] & 7) === CANNON)) out[n++] = to;
            }
            break;
        }
        default:
    }
    return n;
}

// 両方の王が、間に駒がないまま同じ筋で向かい合っているか
export function facing(board) {
    const a = kingSquare(board, HAN);
    const b = kingSquare(board, CHO);
    if (a < 0 || b < 0 || colOf(a) !== colOf(b)) return false;
    for (let sq = a + COLS; sq < b; sq += COLS) if (board[sq]) return false;
    return true;
}

// from の駒の、指せる手。[{ from, to, capture }]
// 自分の王が王手のままになる手は指せない。王が向かい合っているとき（相手が向かい合わせた直後）は、向かい合いを解く手だけ
export function legalMovesFrom(board, from) {
    const p = board[from];
    if (!p) return [];
    const side = p >> 3;
    const mustBreak = facing(board);
    const list = [];
    for (const to of pseudoMovesFrom(board, from, [])) {
        const taken = board[to];
        board[to] = p;
        board[from] = 0;
        const safe = !inCheck(board, side) && !(mustBreak && facing(board));
        board[from] = p;
        board[to] = taken;
        if (safe) list.push({ from, to, capture: taken });
    }
    return list;
}

export function legalMoves(board, side) {
    const list = [];
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (p && (p >> 3) === side) list.push(...legalMovesFrom(board, sq));
    }
    return list;
}

// 手番を休めるか：向かい合いを受けるとき、または王手をかけられていないとき
export const canPass = (board, side) => facing(board) || !inCheck(board, side);
