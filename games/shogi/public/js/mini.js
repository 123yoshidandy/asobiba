/**
 * 3×4 の将棋（DOM に依存しない）。盤の局面・棋譜の文字・CPU の読み
 * 駒は本将棋の種類の番号を使い、動きだけが違う（王は周りの8升、飛は縦横に1升、角は斜めに1升、歩は前に1升、と は金の動き）
 * 升は sq = 段 × 3 + 列（段 0 が後手の一番奥ではない側の上端、列 0 が3筋）。手の整数の形は rules.js と同じ
 *
 * 勝ち：相手の王を取る。または、自分の王が一番奥の段に着いて、次の相手の手で取られない
 * 王手の放置・二歩・打ち歩詰めの禁じ手はない。歩は一番奥に着くと必ず と に成る（打った歩は成らない）
 */

import {
    SENTE, GOTE, FU, KA, HI, OU, TO, PROMOTE, PROMOTE_FLAG, DROP_BASE,
    pieceOf, sideOf, typeOf, unpromote
} from './rules.js';
import { KAN, ZEN, PIECE_NAME, SIDE_MARK } from './notation.js';

export const COLS = 3;
export const ROWS = 4;
export const CELLS = COLS * ROWS;
export const MINI_REPETITION = 3;

const DIRS = {
    [FU]: [[-1, 0]],
    [HI]: [[-1, 0], [1, 0], [0, -1], [0, 1]],
    [KA]: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    [OU]: [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]],
    [TO]: [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]]
};

// STEPS[side][type][sq]：行ける升
const STEPS = [SENTE, GOTE].map(side => Array.from({ length: 16 }, (_, type) => Array.from({ length: CELLS }, (_, sq) =>
    (DIRS[type] ?? [])
        .map(([dr, dc]) => [Math.floor(sq / COLS) + (side === SENTE ? dr : -dr), (sq % COLS) + (side === SENTE ? dc : -dc)])
        .filter(([r, c]) => r >= 0 && r < ROWS && c >= 0 && c < COLS)
        .map(([r, c]) => r * COLS + c))));

export const goalRow = (side) => (side === SENTE ? 0 : ROWS - 1);

export function miniAttacks(board, sq) {
    const p = board[sq];
    return p ? [...STEPS[sideOf(p)][typeOf(p)][sq]] : [];
}

export class MiniPosition {
    constructor() {
        const g = (t) => pieceOf(GOTE, t);
        this.board = [g(HI), g(OU), g(KA), 0, g(FU), 0, 0, FU, 0, KA, OU, HI];
        this.hands = [new Array(8).fill(0), new Array(8).fill(0)];
        this.side = SENTE;
        this.kings = [10, 1];
        this.caps = [];
    }

    clone() {
        const pos = new MiniPosition();
        pos.board = [...this.board];
        pos.hands = [[...this.hands[0]], [...this.hands[1]]];
        pos.side = this.side;
        pos.kings = [...this.kings];
        return pos;
    }

    // 同じ局面かを比べる文字（本将棋の toSfen と同じく、空白の次が手番）
    toSfen() {
        const hands = this.hands.map(h => h.join('')).join('-');
        return `${this.board.join(',')} ${this.side === SENTE ? 'b' : 'w'} ${hands}`;
    }

    // CPU の乱数のもと
    get h1() {
        let h = 0x811c9dc5;
        for (const ch of this.toSfen()) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
        return h | 0;
    }

    make(m) {
        const us = this.side;
        const from = m & 127;
        const to = (m >> 7) & 127;
        if (from > DROP_BASE) {
            this.hands[us][from - DROP_BASE]--;
            this.board[to] = pieceOf(us, from - DROP_BASE);
            this.caps.push(0);
        } else {
            const p = this.board[from];
            const cap = this.board[to];
            if (cap && typeOf(cap) !== OU) this.hands[us][unpromote(typeOf(cap))]++;
            if (cap && typeOf(cap) === OU) this.kings[sideOf(cap)] = -1;
            this.board[from] = 0;
            this.board[to] = m & PROMOTE_FLAG ? p + PROMOTE : p;
            if (typeOf(p) === OU) this.kings[us] = to;
            this.caps.push(cap);
        }
        this.side ^= 1;
    }

    unmake(m) {
        this.side ^= 1;
        const us = this.side;
        const from = m & 127;
        const to = (m >> 7) & 127;
        const cap = this.caps.pop();
        if (from > DROP_BASE) {
            this.board[to] = 0;
            this.hands[us][from - DROP_BASE]++;
            return;
        }
        const p = m & PROMOTE_FLAG ? this.board[to] - PROMOTE : this.board[to];
        this.board[to] = cap;
        this.board[from] = p;
        if (typeOf(p) === OU) this.kings[us] = from;
        if (cap && typeOf(cap) === OU) this.kings[sideOf(cap)] = to;
        else if (cap) this.hands[us][unpromote(typeOf(cap))]--;
    }

    attacked(sq, by) {
        return sq >= 0 && this.board.some((p, from) => p && sideOf(p) === by && STEPS[by][typeOf(p)][from].includes(sq));
    }

    inCheck(side = this.side) {
        return this.attacked(this.kings[side], side ^ 1);
    }

    legalMoves() {
        const us = this.side;
        const list = [];
        for (let sq = 0; sq < CELLS; sq++) {
            const p = this.board[sq];
            if (!p || sideOf(p) !== us) continue;
            for (const to of STEPS[us][typeOf(p)][sq]) {
                if (this.board[to] && sideOf(this.board[to]) === us) continue;
                const promote = typeOf(p) === FU && Math.floor(to / COLS) === goalRow(us);
                list.push(sq | (to << 7) | (promote ? PROMOTE_FLAG : 0));
            }
        }
        for (const type of [HI, KA, FU]) {
            if (!this.hands[us][type]) continue;
            for (let to = 0; to < CELLS; to++) if (!this.board[to]) list.push((DROP_BASE + type) | (to << 7));
        }
        return list;
    }

    hasLegalMove() {
        return this.legalMoves().length > 0;
    }

    // 直前の手（make 済み）で決まる勝ちの側（決まらなければ null）
    // 'king'：王を取った。'try'：王が一番奥に着いて取られない（手番の側の王が残っていた場合も）
    result() {
        const us = this.side;
        const mover = us ^ 1;
        const cap = this.caps.at(-1);
        if (cap && typeOf(cap) === OU) return { side: mover, reason: 'king' };
        const reached = (side) => this.kings[side] >= 0 && Math.floor(this.kings[side] / COLS) === goalRow(side);
        if (reached(us)) return { side: us, reason: 'try' };
        if (reached(mover) && !this.attacked(this.kings[mover], us)) return { side: mover, reason: 'try' };
        return null;
    }
}

export const miniSquareName = (sq) => `${ZEN[COLS - (sq % COLS)]}${KAN[Math.floor(sq / COLS) + 1]}`;

// 指す前の局面 pos で、手 m を棋譜の文字にする
export function miniMoveText(pos, m, prevTo = null, marks = SIDE_MARK) {
    const from = m & 127;
    const to = (m >> 7) & 127;
    const place = to === prevTo ? '同' : miniSquareName(to);
    const same = (type) => pos.legalMoves().filter(x => (x & 127) < CELLS && ((x >> 7) & 127) === to && pos.board[x & 127] === pieceOf(pos.side, type) && (x & 127) !== from);
    if (from > DROP_BASE) {
        const type = from - DROP_BASE;
        return `${marks[pos.side]}${place}${PIECE_NAME[type]}${same(type).length ? '打' : ''}`;
    }
    const type = typeOf(pos.board[from]);
    // 同じ駒が2枚行けるときは、元の升を添える
    const origin = same(type).length ? `（${miniSquareName(from)}）` : '';
    return `${marks[pos.side]}${place}${PIECE_NAME[type]}${m & PROMOTE_FLAG ? '成' : ''}${origin}`;
}

// ---- CPU の読み ----

const MATE = 100000;
const VALUE = { [FU]: 100, [KA]: 400, [HI]: 500, [TO]: 450, [OU]: 0 };

function evaluate(pos) {
    let score = 0;
    pos.board.forEach((p, sq) => {
        if (!p) return;
        const side = sideOf(p);
        let v = VALUE[typeOf(p)];
        if (typeOf(p) === OU) v = Math.abs(Math.floor(sq / COLS) - goalRow(side ^ 1)) * 40;
        score += side === SENTE ? v : -v;
    });
    for (const type of [FU, KA, HI]) score += (pos.hands[0][type] - pos.hands[1][type]) * VALUE[type] * 1.1;
    return Math.round(pos.side === SENTE ? score : -score);
}

class Abort extends Error {}

// 根の手ごとの点を返す（点の高い順）。seen：対局に現れた局面（戻る手は引き分けとみなす）
export function miniAnalyze(position, { depth = 2, nodeLimit = Infinity, seen = new Set() } = {}) {
    const pos = position.clone();
    let nodes = 0;
    const path = new Set([pos.toSfen()]);

    // 指したあとの点を、指した側から見て返す
    const after = (m, d, alpha, beta, ply) => {
        pos.make(m);
        try {
            const result = pos.result();
            if (result) return result.side === (pos.side ^ 1) ? MATE - ply : -MATE + ply;
            const key = pos.toSfen();
            if (seen.has(key) || path.has(key)) return 0;
            path.add(key);
            try {
                return -search(d - 1, -beta, -alpha, ply + 1);
            } finally {
                path.delete(key);
            }
        } finally {
            pos.unmake(m);
        }
    };

    // 深さが尽きたら、取る手だけを読む
    const search = (d, alpha, beta, ply) => {
        if (++nodes > nodeLimit) throw new Abort();
        let moves = pos.legalMoves();
        if (d <= 0) {
            const stand = evaluate(pos);
            if (stand >= beta || ply > 12) return stand;
            alpha = Math.max(alpha, stand);
            moves = moves.filter(m => pos.board[(m >> 7) & 127]);
        } else {
            if (!moves.length) return -MATE + ply;
        }
        const victim = (m) => { const p = pos.board[(m >> 7) & 127]; return p ? (typeOf(p) === OU ? 10000 : VALUE[typeOf(p)]) : 0; };
        moves.sort((a, b) => victim(b) - victim(a));
        for (const m of moves) {
            const score = after(m, d, alpha, beta, ply);
            if (score > alpha) alpha = score;
            if (alpha >= beta) break;
        }
        return alpha;
    };

    const root = pos.legalMoves();
    let done = root.map(move => ({ move, score: 0 }));
    for (let d = 1; d <= depth; d++) {
        try {
            const scored = root.map(move => ({ move, score: after(move, d, -MATE, MATE, 0) }));
            done = scored.sort((a, b) => b.score - a.score);
        } catch (error) {
            if (!(error instanceof Abort)) throw error;
            break;
        }
        if (done.length && Math.abs(done[0].score) > MATE - 100) break;
    }
    return { scored: done, nodes };
}
