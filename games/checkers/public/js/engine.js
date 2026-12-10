/**
 * CPU の読みの部品（DOM に依存しない）
 * 速さのため、盤を Int8Array(64) で持ち、手を数の並び（record）で作って、盤を直接動かして戻す
 * 0 空き／1 赤の駒／2 白の駒／3 赤のキング／4 白のキング（rules.js と同じ）
 *
 * - アルファベータ法（ネガマックス）。点は、駒の価値（ふつうの駒は進んだ段数、キングは中央寄り）の差
 * - 取れる手は必ず取るので、深さが尽きても、取る手が残っているあいだは読み続ける（取り合いの途中で点を付けない）
 * - 読む深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 * - 取る手の生成は rules.js と同じ決まり（取られた駒は手が終わるまで残る）。テストで perft の数を突き合わせる
 */

import { legalMoves, applyMove } from './rules.js';

export const WIN = 100000;

const COLOR = [0, 1, 2, 1, 2];
const KING = [0, 0, 0, 1, 1];
const MAX_CAPS = 12;
const REC = 4 + MAX_CAPS;       // 1手の記録：元・先・取った数・成るか・取った駒（マス｜駒<<6）…
const MAX_MOVES = 48;           // 1局面の手の上限（余裕を見た値。実際は 30 に届かない）
const MAX_PLY = 80;

// 斜めの向き：0 左上・1 右上・2 左下・3 右下。N1 は隣、N2 は跳んだ先（盤の外は -1）
const N1 = new Int8Array(256).fill(-1);
const N2 = new Int8Array(256).fill(-1);
const DR = [-1, -1, 1, 1];
const DC = [-1, 1, -1, 1];
for (let sq = 0; sq < 64; sq++) {
    const r = sq >> 3;
    const c = sq & 7;
    for (let d = 0; d < 4; d++) {
        const r1 = r + DR[d];
        const c1 = c + DC[d];
        if (r1 >= 0 && r1 < 8 && c1 >= 0 && c1 < 8) N1[sq * 4 + d] = r1 * 8 + c1;
        const r2 = r + 2 * DR[d];
        const c2 = c + 2 * DC[d];
        if (r2 >= 0 && r2 < 8 && c2 >= 0 && c2 < 8) N2[sq * 4 + d] = r2 * 8 + c2;
    }
}
const PLAY = [];
for (let sq = 0; sq < 64; sq++) if (((sq >> 3) + (sq & 7)) % 2 === 1) PLAY.push(sq);
// 駒の動く向きの範囲（赤のふつうの駒は上の2つ、白は下の2つ、キングは4つ）
const DIR_LO = [0, 0, 2, 0, 0];
const DIR_HI = [0, 2, 4, 4, 4];
const KING_ROW = [0, 0, 7];

// 中央のマスの加点
const CENTER = new Int8Array(64);
for (const sq of PLAY) {
    const r = sq >> 3;
    const c = sq & 7;
    if (r >= 2 && r <= 5 && c >= 2 && c <= 5) CENTER[sq] = 3;
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(limit = Infinity) {
        this.nodes = 0;
        this.limit = limit;
        this.buf = new Int16Array(MAX_PLY * MAX_MOVES * REC);
        this.order = Array.from({ length: MAX_PLY }, () => new Int8Array(MAX_MOVES));
        this.keys = new Int16Array(MAX_MOVES);
        this.caps = new Int16Array(MAX_CAPS + 1);
        this.mark = new Uint8Array(64);
        this.count = 0;
        this.base = 0;
        this.isJump = false;
    }

    emit(from, to, ncaps, promote) {
        if (this.count >= MAX_MOVES) return;
        const o = this.base + this.count * REC;
        const buf = this.buf;
        buf[o] = from;
        buf[o + 1] = to;
        buf[o + 2] = ncaps;
        buf[o + 3] = promote ? 1 : 0;
        for (let k = 0; k < ncaps; k++) buf[o + 4 + k] = this.caps[k];
        this.count++;
    }

    jumpFrom(b, color, piece, origin, sq, depth) {
        let extended = false;
        const hi = DIR_HI[piece];
        for (let d = DIR_LO[piece]; d < hi; d++) {
            const over = N1[sq * 4 + d];
            if (over < 0) continue;
            const land = N2[sq * 4 + d];
            if (land < 0) continue;
            const po = b[over];
            if (po === 0 || COLOR[po] === color || this.mark[over] || b[land] !== 0 || depth >= MAX_CAPS) continue;
            extended = true;
            this.mark[over] = 1;
            this.caps[depth] = over | (po << 6);
            if (!KING[piece] && (land >> 3) === KING_ROW[color]) this.emit(origin, land, depth + 1, true);
            else this.jumpFrom(b, color, piece, origin, land, depth + 1);
            this.mark[over] = 0;
        }
        if (!extended && depth > 0) this.emit(origin, sq, depth, false);
    }

    // color の手を base から並べ、数を返す。取る手があれば取る手だけで、isJump を立てる
    gen(b, color, base) {
        this.count = 0;
        this.base = base;
        for (let i = 0; i < 32; i++) {
            const sq = PLAY[i];
            const piece = b[sq];
            if (COLOR[piece] !== color) continue;
            b[sq] = 0;
            this.jumpFrom(b, color, piece, sq, sq, 0);
            b[sq] = piece;
        }
        if (this.count > 0) {
            this.isJump = true;
            return this.count;
        }
        this.isJump = false;
        for (let i = 0; i < 32; i++) {
            const sq = PLAY[i];
            const piece = b[sq];
            if (COLOR[piece] !== color) continue;
            const hi = DIR_HI[piece];
            for (let d = DIR_LO[piece]; d < hi; d++) {
                const to = N1[sq * 4 + d];
                if (to >= 0 && b[to] === 0) this.emit(sq, to, 0, !KING[piece] && (to >> 3) === KING_ROW[color]);
            }
        }
        return this.count;
    }

    apply(b, o) {
        const buf = this.buf;
        const from = buf[o];
        const piece = b[from];
        b[from] = 0;
        const n = buf[o + 2];
        for (let k = 0; k < n; k++) b[buf[o + 4 + k] & 63] = 0;
        b[buf[o + 1]] = buf[o + 3] ? piece + 2 : piece;
    }

    undo(b, o) {
        const buf = this.buf;
        const to = buf[o + 1];
        const piece = buf[o + 3] ? b[to] - 2 : b[to];
        b[to] = 0;
        b[buf[o]] = piece;
        const n = buf[o + 2];
        for (let k = 0; k < n; k++) {
            const e = buf[o + 4 + k];
            b[e & 63] = e >> 6;
        }
    }

    // 試す順を決める（取る数の多い手、成る手、中央へ進む手の順）
    sortMoves(base, n, ply) {
        const order = this.order[ply];
        const keys = this.keys;
        const buf = this.buf;
        for (let i = 0; i < n; i++) {
            const o = base + i * REC;
            keys[i] = buf[o + 2] * 100 + buf[o + 3] * 60 + CENTER[buf[o + 1]];
            let j = i;
            while (j > 0 && keys[order[j - 1]] < keys[i]) {
                order[j] = order[j - 1];
                j--;
            }
            order[j] = i;
        }
        return order;
    }

    search(b, color, depth, alpha, beta, ply) {
        if (++this.nodes > this.limit) throw ABORT;
        const base = ply * MAX_MOVES * REC;
        const n = this.gen(b, color, base);
        const jump = this.isJump;
        if (n === 0) return -WIN + ply;
        if ((depth <= 0 && !jump) || ply >= MAX_PLY - 2) return evaluate(b, color);
        const order = n > 1 ? this.sortMoves(base, n, ply) : null;
        let best = -Infinity;
        for (let i = 0; i < n; i++) {
            const o = base + (order ? order[i] : i) * REC;
            this.apply(b, o);
            const v = -this.search(b, 3 - color, depth - 1, -beta, -alpha, ply + 1);
            this.undo(b, o);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }

    // 確かめ用：depth 手先までの、手の列の数（取る手の途中は数えない）
    perft(b, color, depth, ply = 0) {
        if (depth === 0) return 1;
        const base = ply * MAX_MOVES * REC;
        const n = this.gen(b, color, base);
        let total = 0;
        for (let i = 0; i < n; i++) {
            const o = base + i * REC;
            this.apply(b, o);
            total += this.perft(b, 3 - color, depth - 1, ply + 1);
            this.undo(b, o);
        }
        return total;
    }
}

// color の手番から見た局面の点（駒の価値の差）
export function evaluate(b, color) {
    let score = 0;
    let mine = 0;
    let theirs = 0;
    for (let i = 0; i < 32; i++) {
        const sq = PLAY[i];
        const p = b[sq];
        if (!p) continue;
        const own = COLOR[p];
        let value;
        if (KING[p]) {
            value = 160 + CENTER[sq] * 2;
        } else {
            const r = sq >> 3;
            const advance = own === 1 ? 7 - r : r;
            value = 100 + advance * 3 + CENTER[sq];
            if (advance === 6) value += 10;       // あと1歩でキング
            if (advance === 0) value += 5;        // 自陣の最後の段を守る駒
            if ((sq & 7) === 0 || (sq & 7) === 7) value -= 2;
        }
        if (own === color) { score += value; mine++; }
        else { score -= value; theirs++; }
    }
    // 駒が少ない終盤で優勢なら、相手の駒へ近づく（逃げ回られて引き分けになるのを減らす）
    if (mine + theirs <= 8 && mine !== theirs) {
        let near = 8;
        for (let i = 0; i < 32; i++) {
            const a = PLAY[i];
            if (COLOR[b[a]] !== color) continue;
            for (let j = 0; j < 32; j++) {
                const c = PLAY[j];
                if (COLOR[b[c]] !== 3 - color) continue;
                const dist = Math.max(Math.abs((a >> 3) - (c >> 3)), Math.abs((a & 7) - (c & 7)));
                if (dist < near) near = dist;
            }
        }
        score += (mine > theirs ? -1 : 1) * near * 3;
    }
    return score;
}

export const toBoard = (board64) => Int8Array.from(board64);

// 手の列の数（確かめ用）
export function perft(board64, color, depth) {
    return new Searcher().perft(toBoard(board64), color, depth);
}

/**
 * 根の手それぞれの点
 * board64：盤、color：手番の色、opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit, margin }
 * 戻り値：{ moves（rules.js の手）, scored: [{ index, score }]（index は moves の番号）, depth, nodes }
 *   margin：一番良い手との差がこの範囲の手の点を、正しく求める（それより悪い手は上限だけ分かる）。既定は 1
 */
export function analyze(board64, color, opt) {
    const moves = legalMoves(board64, color);
    if (!moves.length) return { moves, scored: [], depth: 0, nodes: 0 };
    const s = new Searcher();
    const children = moves.map(m => toBoard(applyMove(board64, m)));
    let scored = moves.map((_, index) => ({ index, score: 0 }));
    let reached = 0;
    const margin = opt.margin ?? 1;
    for (let d = 1; d <= (opt.maxDepth ?? opt.depth); d++) {
        // 決めた深さまでは必ず読み、そのあとは局面の数が上限に届くまで1手ずつ深くする
        s.limit = d > opt.depth ? (opt.nodeLimit ?? Infinity) : Infinity;
        const order = [...scored].sort((x, y) => y.score - x.score);
        let alpha = -Infinity;
        try {
            scored = order.map(({ index }) => {
                const v = -s.search(children[index], 3 - color, d - 1, -Infinity, -(alpha - margin), 1);
                if (v > alpha) alpha = v;
                return { index, score: v };
            });
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { moves, scored, depth: reached, nodes: s.nodes };
}
