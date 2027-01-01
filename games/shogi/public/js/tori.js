/**
 * 禽将棋（とりしょうぎ。7×7）の盤と駒の動き（DOM に依存しない）
 * 盤は 9×9 の右上（1〜7筋、一〜七段）を使う。升の番号・手の整数の形・指す/戻すは本将棋の Position と同じ
 * 駒は本将棋の種類の番号を使い回す：燕=歩、雉=香、左の鶉=桂、右の鶉=銀、鶴=金、鷹=角、鵬=玉、鳫=と（成った燕）、鵰=馬（成った鷹）
 *
 * - 燕と鷹は、敵陣（奥の2段）に入る手・敵陣から動く手で必ず成る
 * - 持ち駒の燕は、一番奥の段・燕が2枚ある筋には打てない。打った燕で詰ませるのは禁じ手
 * - 同じ局面が3回目になったとき、手番の側は（王手されていなければ）その局面で指した手をもう指せない（banned。game.js が入れる）
 */

import { Position, SENTE, GOTE, SIZE, PROMOTE, PROMOTE_FLAG, DROP_BASE, pieceOf, sideOf, typeOf, rowOf, colOf, moveFrom, moveTo, isDrop, dropType, isPromote } from './rules.js';
import { squareName, pieceName, SIDE_MARK } from './notation.js';

export const TORI = 7;
export const SWALLOW = 1, PHEASANT = 2, LEFT_QUAIL = 3, RIGHT_QUAIL = 4, CRANE = 5, FALCON = 6, PHOENIX = 8;
export const GOOSE = SWALLOW + PROMOTE, EAGLE = FALCON + PROMOTE;
// 同じ局面がこの回数になったら引き分け（手を変える決まりがあっても終わらないときの歯止め）
export const TORI_LIMIT = 5;

const LEFT = SIZE - TORI;   // 使うのは右の7列
export const toriSquare = (row, col) => row * SIZE + LEFT + col;
export const insideTori = (sq) => sq >= 0 && sq < 81 && rowOf(sq) < TORI && colOf(sq) >= LEFT;

// 先手から見た向き（上が -1）。[段の差, 列の差]。走る向きは [段, 列, 進める数]
const ALL8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const STEP_DIRS = {
    [SWALLOW]: [[-1, 0]],
    [PHEASANT]: [[-2, 0], [1, -1], [1, 1]],
    [LEFT_QUAIL]: [[1, -1]],
    [RIGHT_QUAIL]: [[1, 1]],
    [CRANE]: ALL8.filter(([r]) => r !== 0),
    [FALCON]: ALL8.filter(([r, c]) => !(r === 1 && c === 0)),
    [PHOENIX]: ALL8,
    [GOOSE]: [[-2, -2], [-2, 2], [2, 0]],
    [EAGLE]: [[-1, 0], [0, -1], [0, 1]]
};
const SLIDE_DIRS = {
    [LEFT_QUAIL]: [[-1, 0], [1, 1]],
    [RIGHT_QUAIL]: [[-1, 0], [1, -1]],
    [EAGLE]: [[-1, -1], [-1, 1], [1, 0], [1, -1, 2], [1, 1, 2]]
};

const STEPS = [[], []];
const RAYS = [[], []];
for (const side of [SENTE, GOTE]) {
    const sign = side === SENTE ? 1 : -1;
    for (let type = 0; type < 16; type++) {
        STEPS[side][type] = [];
        RAYS[side][type] = [];
        for (let sq = 0; sq < 81; sq++) {
            const at = (dr, dc, n) => [rowOf(sq) + dr * sign * n, colOf(sq) + dc * sign * n];
            const inside = ([r, c]) => r >= 0 && r < TORI && c >= LEFT && c < SIZE;
            const on = insideTori(sq);
            STEPS[side][type][sq] = on ? (STEP_DIRS[type] ?? []).map(([dr, dc]) => at(dr, dc, 1)).filter(inside).map(([r, c]) => r * SIZE + c) : [];
            RAYS[side][type][sq] = on ? (SLIDE_DIRS[type] ?? []).map(([dr, dc, length = TORI]) => {
                const ray = [];
                for (let n = 1; n <= length && inside(at(dr, dc, n)); n++) {
                    const [r, c] = at(dr, dc, n);
                    ray.push(r * SIZE + c);
                }
                return ray;
            }).filter(ray => ray.length) : [];
        }
    }
}

// 利きの判定は CPU の読みが何度も呼ぶので、升と利かせる側ごとに、駒の種類をまとめて1つの並びにしておく
// NEAR[sq*2+by]：[升, 駒, 升, 駒, …]、FAR[sq*2+by]：[駒, 線の升の並び]
const NEAR = [];
const FAR = [];
for (let sq = 0; sq < 81; sq++) {
    for (const by of [SENTE, GOTE]) {
        const near = [];
        const far = [];
        // 逆の側の動きをたどると、sq へ利く駒の升になる
        for (let type = 1; type < 16; type++) {
            const piece = pieceOf(by, type);
            for (const x of STEPS[by ^ 1][type][sq]) near.push(x, piece);
            for (const ray of RAYS[by ^ 1][type][sq]) far.push({ piece, ray });
        }
        NEAR.push(Int8Array.from(near));
        FAR.push(far);
    }
}

// board[sq] の駒の利き（味方のいる升も入る）
export function toriAttacks(board, sq) {
    const p = board[sq];
    if (!p) return [];
    const squares = [...STEPS[sideOf(p)][typeOf(p)][sq]];
    for (const ray of RAYS[sideOf(p)][typeOf(p)][sq]) {
        for (const to of ray) {
            squares.push(to);
            if (board[to]) break;
        }
    }
    return squares;
}

const ownRow = (side, sq) => (side === SENTE ? rowOf(sq) : TORI - 1 - rowOf(sq));   // 自分から見て一番奥が 0
export const inToriZone = (side, sq) => ownRow(side, sq) < 2;
export const lastRank = (side, sq) => ownRow(side, sq) === 0;
export function swallowsInFile(board, side, sq) {
    const swallow = pieceOf(side, SWALLOW);
    let count = 0;
    for (let at = colOf(sq); at < board.length; at += SIZE) if (board[at] === swallow) count++;
    return count;
}

export class ToriPosition extends Position {
    constructor() {
        super();
        this.tori = true;
        this.size = TORI;
        this.banned = null;   // { key, moves }：この局面で指せなくなった手
    }

    static initial() {
        const pos = new ToriPosition();
        // 先手の駒。後手は点対称
        const put = (row, col, type) => {
            pos.board[toriSquare(row, col)] = pieceOf(SENTE, type);
            pos.board[toriSquare(TORI - 1 - row, TORI - 1 - col)] = pieceOf(GOTE, type);
        };
        [LEFT_QUAIL, PHEASANT, CRANE, PHOENIX, CRANE, PHEASANT, RIGHT_QUAIL].forEach((type, col) => put(6, col, type));
        put(5, 3, FALCON);
        for (let col = 0; col < TORI; col++) put(4, col, SWALLOW);
        put(3, 4, SWALLOW);
        pos.refresh();
        return pos;
    }

    // toSfen の文字から作り直す（駒の字は本将棋の種類の番号のもの）
    static fromSfen(sfen) {
        const nine = sfen.split(' ')[0].split('/').map(row => `${LEFT}${row}`.replace(/^(\d)(\d)/, (_, a, b) => Number(a) + Number(b))).join('/');
        const base = Position.fromSfen(`${nine}/9/9 ${sfen.split(' ').slice(1).join(' ')}`);
        const pos = new ToriPosition();
        pos.board = base.board;
        pos.hands = base.hands;
        pos.side = base.side;
        pos.refresh();
        return pos;
    }

    clone() {
        const pos = new ToriPosition();
        pos.board = [...this.board];
        pos.hands = [[...this.hands[0]], [...this.hands[1]]];
        pos.side = this.side;
        pos.kings = [...this.kings];
        pos.h1 = this.h1;
        pos.h2 = this.h2;
        pos.banned = this.banned;
        return pos;
    }

    attacked(sq, by) {
        if (sq < 0) return false;
        const b = this.board;
        const near = NEAR[sq * 2 + by];
        for (let i = 0; i < near.length; i += 2) if (b[near[i]] === near[i + 1]) return true;
        const far = FAR[sq * 2 + by];
        for (let k = 0; k < far.length; k++) {
            const { piece, ray } = far[k];
            for (let i = 0; i < ray.length; i++) {
                const p = b[ray[i]];
                if (!p) continue;
                if (p === piece) return true;
                break;
            }
        }
        return false;
    }

    pseudoMoves(list = [], { captures = false } = {}) {
        const us = this.side;
        const b = this.board;
        const push = (from, to, type) => {
            const promote = (type === SWALLOW || type === FALCON) && (inToriZone(us, from) || inToriZone(us, to));
            if (captures && !b[to] && !promote) return;
            list.push(from | (to << 7) | (promote ? PROMOTE_FLAG : 0));
        };
        for (let sq = 0; sq < 81; sq++) {
            const p = b[sq];
            if (!p || sideOf(p) !== us) continue;
            const type = typeOf(p);
            for (const to of STEPS[us][type][sq]) if (!b[to] || sideOf(b[to]) !== us) push(sq, to, type);
            for (const ray of RAYS[us][type][sq]) {
                for (const to of ray) {
                    if (b[to] && sideOf(b[to]) === us) break;
                    push(sq, to, type);
                    if (b[to]) break;
                }
            }
        }
        if (captures) return list;
        for (let type = SWALLOW; type <= FALCON; type++) {
            if (!this.hands[us][type]) continue;
            for (let to = 0; to < 81; to++) {
                if (!insideTori(to) || b[to]) continue;
                if (type === SWALLOW && (lastRank(us, to) || swallowsInFile(b, us, to) >= 2)) continue;
                list.push((DROP_BASE + type) | (to << 7));
            }
        }
        return list;
    }

    legalMoves() {
        const moves = super.legalMoves();
        return this.banned?.key === this.toSfen() ? moves.filter(m => !this.banned.moves.has(m)) : moves;
    }

    hasLegalMove() {
        return this.banned?.key === this.toSfen() ? this.legalMoves().length > 0 : super.hasLegalMove();
    }
}

// 指す前の局面 pos で、手 m を棋譜の文字にする。同じ駒が2枚行けるときは、元の升を添える
export function toriMoveText(pos, m, prevTo = null, marks = SIDE_MARK) {
    const to = moveTo(m);
    const place = to === prevTo ? '同　' : squareName(to);
    const from = isDrop(m) ? -1 : moveFrom(m);
    const piece = isDrop(m) ? pieceOf(pos.side, dropType(m)) : pos.board[from];
    const others = pos.legalMoves().some(x => !isDrop(x) && moveTo(x) === to && moveFrom(x) !== from && pos.board[moveFrom(x)] === piece);
    const name = pieceName(typeOf(piece), 'tori');
    if (isDrop(m)) return `${marks[pos.side]}${place}${name}${others ? '打' : ''}`;
    return `${marks[pos.side]}${place}${name}${isPromote(m) ? '成' : ''}${others ? `（${squareName(from)}）` : ''}`;
}
