/**
 * CPU の読みの部品（DOM に依存しない）
 * 速さのため、盤を Int8Array(64) で持ち、手を数の並び（record）で作って、盤を直接動かして戻す
 * 0 空き／1 赤の駒／2 白の駒／3 赤のキング／4 白のキング（rules.js と同じ）
 * 盤は 8×8 と 10×10。大きさごとに、斜めの隣の表（geo）を作って覚える（盤の大きさは配列の長さから分かる）
 * 逆ルール（misere）：動かせなくなった側（駒がなくなる場合を含む）が勝つ。点は、ふつうの評価の符号を逆にする
 *
 * とんで来る王（flying）：キングは何マスでも進み、離れた駒を跳び越える（rules.js と同じ決まり）
 *
 * - 読みの間は、色ごとの駒の場所をビットで持ち、点と駒の数を差分で直す（駒のあるマスだけを、マスの順に回る）
 * - アルファベータ法（ネガマックス）。点は、駒の価値（ふつうの駒は進んだ段数、キングは中央寄り）の差
 * - 取れる手は必ず取るので、深さが尽きても、取る手が残っているあいだは読み続ける（取り合いの途中で点を付けない）
 * - 読む深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 * - 取る手の生成は rules.js と同じ決まり（取られた駒は手が終わるまで残る）。テストで perft の数を突き合わせる
 */

import { legalMoves, applyMove, sizeOf, SIZES } from './rules.js';

export const WIN = 100000;

const COLOR = [0, 1, 2, 1, 2];
const KING = [0, 0, 0, 1, 1];
const MAX_CAPS = 20;
const REC = 4 + MAX_CAPS;       // 1手の記録：元・先・取った数・成るか・取った駒（マス｜駒<<SHIFT）…
const SHIFT = 7;                // 取った駒の記録で、マスの番号（100マスまで）の上に駒の種類を重ねる位置
const MASK = (1 << SHIFT) - 1;
const MAX_MOVES = 80;           // 1局面の手の上限（余裕を見た値。実際は 8×8 で 30、10×10 で 50 に届かない）
const MAX_MOVES_FLYING = 256;   // とんで来る王は降りる先が多いので、広げる
const MAX_PLY = 80;

// 駒の動く向きの範囲（赤のふつうの駒は上の2つ、白は下の2つ、キングは4つ）
const DIR_LO = [0, 0, 2, 0, 0];
const DIR_HI = [0, 2, 4, 4, 4];

const DR = [-1, -1, 1, 1];
const DC = [-1, 1, -1, 1];
const geos = new Map();

// 盤の大きさごとの表。向きは 0 左上・1 右上・2 左下・3 右下。N1 は隣、N2 は跳んだ先（盤の外は -1）
function geo(size) {
    let g = geos.get(size);
    if (g) return g;
    if (!SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
    const cells = size * size;
    const N1 = new Int16Array(cells * 4).fill(-1);
    const N2 = new Int16Array(cells * 4).fill(-1);
    const ROW = new Uint8Array(cells);
    const COL = new Uint8Array(cells);
    const PLAY = [];
    const INDEX = new Int8Array(cells).fill(-1);    // マス → PLAY の何番目か
    const CENTER = new Int8Array(cells);
    const lo = size / 2 - 2;       // 中央の4段（8×8 は 2〜5、10×10 は 3〜6）
    for (let sq = 0; sq < cells; sq++) {
        const r = Math.floor(sq / size);
        const c = sq % size;
        ROW[sq] = r;
        COL[sq] = c;
        for (let d = 0; d < 4; d++) {
            const r1 = r + DR[d];
            const c1 = c + DC[d];
            if (r1 >= 0 && r1 < size && c1 >= 0 && c1 < size) N1[sq * 4 + d] = r1 * size + c1;
            const r2 = r + 2 * DR[d];
            const c2 = c + 2 * DC[d];
            if (r2 >= 0 && r2 < size && c2 >= 0 && c2 < size) N2[sq * 4 + d] = r2 * size + c2;
        }
        if ((r + c) % 2 === 1) {
            INDEX[sq] = PLAY.length;
            PLAY.push(sq);
            // 中央のマスの加点
            if (r >= lo && r <= lo + 3 && c >= lo && c <= lo + 3) CENTER[sq] = 3;
        }
    }
    g = { size, cells, N1, N2, ROW, COL, PLAY, INDEX, CENTER, KING_ROW: [0, 0, size - 1], values: [null, null] };
    geos.set(size, g);
    return g;
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(limit = Infinity, size = 8, misere = false, flying = false) {
        this.g = geo(size);
        this.misere = misere;
        this.flying = flying;
        this.maxMoves = flying ? MAX_MOVES_FLYING : MAX_MOVES;
        this.nodes = 0;
        this.limit = limit;
        this.buf = new Int16Array(MAX_PLY * this.maxMoves * REC);
        this.order = Array.from({ length: MAX_PLY }, () => new Int16Array(this.maxMoves));
        this.keys = new Int16Array(this.maxMoves);
        this.caps = new Int16Array(MAX_CAPS + 1);
        this.mark = new Uint8Array(this.g.cells);
        this.count = 0;
        this.base = 0;
        this.isJump = false;
        // 色ごとの駒の場所（PLAY の番号のビット。1色につき2語）と、赤から見た駒の点の合計・駒の数。load で盤から作る
        this.words = this.g.PLAY.length > 32 ? 2 : 1;
        this.pieces = new Int32Array(6);
        this.numbers = new Int32Array(3);
        this.material = 0;
        this.values = valuesOf(this.g, flying);
    }

    // 読み始める盤を覚える
    load(b) {
        const { PLAY, cells } = this.g;
        this.pieces.fill(0);
        this.numbers.fill(0);
        this.material = 0;
        for (let i = 0; i < PLAY.length; i++) {
            const p = b[PLAY[i]];
            if (!p) continue;
            this.pieces[COLOR[p] * 2 + (i >> 5)] |= 1 << (i & 31);
            this.numbers[COLOR[p]]++;
            this.material += this.values[p * cells + PLAY[i]];
        }
    }

    // sq の駒の場所のビットを入れ替える
    flip(color, sq) {
        const i = this.g.INDEX[sq];
        this.pieces[color * 2 + (i >> 5)] ^= 1 << (i & 31);
    }

    emit(from, to, ncaps, promote) {
        if (this.count >= this.maxMoves) return;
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
        const { N1, N2, ROW, KING_ROW } = this.g;
        let extended = false;
        const hi = DIR_HI[piece];
        for (let d = DIR_LO[piece]; d < hi; d++) {
            const far = this.flying && KING[piece] === 1;
            let over = N1[sq * 4 + d];
            while (far && over >= 0 && b[over] === 0) over = N1[over * 4 + d];
            if (over < 0) continue;
            // ふつうは跳んだ先（N2 と同じ）。とんで来る王は、その先の空きマスを順に見る
            let land = far ? N1[over * 4 + d] : N2[sq * 4 + d];
            if (land < 0) continue;
            const po = b[over];
            if (po === 0 || COLOR[po] === color || this.mark[over] || b[land] !== 0 || depth >= MAX_CAPS) continue;
            extended = true;
            this.mark[over] = 1;
            while (land >= 0 && b[land] === 0) {
                this.caps[depth] = over | (po << SHIFT);
                if (!KING[piece] && ROW[land] === KING_ROW[color]) this.emit(origin, land, depth + 1, true);
                else this.jumpFrom(b, color, piece, origin, land, depth + 1);
                if (!far) break;
                land = N1[land * 4 + d];
            }
            this.mark[over] = 0;
        }
        if (!extended && depth > 0) this.emit(origin, sq, depth, false);
    }

    // sq の駒に、取る手がありそうか（とんで来る王は、調べずに読ませる）
    mayJump(b, color, piece, sq) {
        if (this.flying && KING[piece] === 1) return true;
        const { N1, N2 } = this.g;
        const hi = DIR_HI[piece];
        for (let d = DIR_LO[piece]; d < hi; d++) {
            const land = N2[sq * 4 + d];
            if (land < 0 || b[land] !== 0) continue;
            const po = b[N1[sq * 4 + d]];
            if (po !== 0 && COLOR[po] !== color) return true;
        }
        return false;
    }

    // color の取る手を base から並べ、数を返す
    genJumps(b, color, base) {
        const { PLAY } = this.g;
        this.count = 0;
        this.base = base;
        for (let w = 0; w < this.words; w++) {
            for (let m = this.pieces[color * 2 + w]; m !== 0; m &= m - 1) {
                const sq = PLAY[w * 32 + 31 - Math.clz32(m & -m)];
                const piece = b[sq];
                if (!this.mayJump(b, color, piece, sq)) continue;
                b[sq] = 0;
                this.jumpFrom(b, color, piece, sq, sq, 0);
                b[sq] = piece;
            }
        }
        return this.count;
    }

    // 取らない手が1つでもあるか
    canStep(b, color) {
        const { N1, PLAY } = this.g;
        for (let w = 0; w < this.words; w++) {
            for (let m = this.pieces[color * 2 + w]; m !== 0; m &= m - 1) {
                const sq = PLAY[w * 32 + 31 - Math.clz32(m & -m)];
                const piece = b[sq];
                const hi = DIR_HI[piece];
                for (let d = DIR_LO[piece]; d < hi; d++) {
                    const to = N1[sq * 4 + d];
                    if (to >= 0 && b[to] === 0) return true;
                }
            }
        }
        return false;
    }

    // color の手を base から並べ、数を返す。取る手があれば取る手だけで、isJump を立てる
    gen(b, color, base) {
        if (this.genJumps(b, color, base) > 0) {
            this.isJump = true;
            return this.count;
        }
        const { N1, ROW, KING_ROW, PLAY } = this.g;
        this.isJump = false;
        for (let w = 0; w < this.words; w++) {
            for (let m = this.pieces[color * 2 + w]; m !== 0; m &= m - 1) {
                const sq = PLAY[w * 32 + 31 - Math.clz32(m & -m)];
                const piece = b[sq];
                const hi = DIR_HI[piece];
                for (let d = DIR_LO[piece]; d < hi; d++) {
                    let to = N1[sq * 4 + d];
                    while (to >= 0 && b[to] === 0) {
                        this.emit(sq, to, 0, !KING[piece] && ROW[to] === KING_ROW[color]);
                        if (!this.flying || !KING[piece]) break;
                        to = N1[to * 4 + d];
                    }
                }
            }
        }
        return this.count;
    }

    apply(b, o) {
        const buf = this.buf;
        const { cells } = this.g;
        const values = this.values;
        const from = buf[o];
        const to = buf[o + 1];
        const piece = b[from];
        const color = COLOR[piece];
        const moved = buf[o + 3] ? piece + 2 : piece;
        b[from] = 0;
        this.flip(color, from);
        this.material += values[moved * cells + to] - values[piece * cells + from];
        const n = buf[o + 2];
        for (let k = 0; k < n; k++) {
            const e = buf[o + 4 + k];
            const sq = e & MASK;
            const taken = e >> SHIFT;
            b[sq] = 0;
            this.flip(COLOR[taken], sq);
            this.numbers[COLOR[taken]]--;
            this.material -= values[taken * cells + sq];
        }
        b[to] = moved;
        this.flip(color, to);
    }

    undo(b, o) {
        const buf = this.buf;
        const { cells } = this.g;
        const values = this.values;
        const from = buf[o];
        const to = buf[o + 1];
        const moved = b[to];
        const piece = buf[o + 3] ? moved - 2 : moved;
        const color = COLOR[piece];
        b[to] = 0;
        this.flip(color, to);
        b[from] = piece;
        this.flip(color, from);
        this.material -= values[moved * cells + to] - values[piece * cells + from];
        const n = buf[o + 2];
        for (let k = 0; k < n; k++) {
            const e = buf[o + 4 + k];
            const sq = e & MASK;
            const taken = e >> SHIFT;
            b[sq] = taken;
            this.flip(COLOR[taken], sq);
            this.numbers[COLOR[taken]]++;
            this.material += values[taken * cells + sq];
        }
    }

    // evaluate と同じ点を、差分で持っている点と駒の数から出す
    evaluate(b, color) {
        const score = color === 1 ? this.material : -this.material;
        if (this.misere) return -score;
        const mine = this.numbers[color];
        const theirs = this.numbers[3 - color];
        if (mine + theirs > 8 || mine === theirs) return score;
        const { ROW, COL, PLAY } = this.g;
        let near = 8;
        for (let w = 0; w < this.words; w++) {
            for (let m = this.pieces[color * 2 + w]; m !== 0; m &= m - 1) {
                const a = PLAY[w * 32 + 31 - Math.clz32(m & -m)];
                for (let v = 0; v < this.words; v++) {
                    for (let o = this.pieces[(3 - color) * 2 + v]; o !== 0; o &= o - 1) {
                        const c = PLAY[v * 32 + 31 - Math.clz32(o & -o)];
                        const dist = Math.max(Math.abs(ROW[a] - ROW[c]), Math.abs(COL[a] - COL[c]));
                        if (dist < near) near = dist;
                    }
                }
            }
        }
        return score + (mine > theirs ? -1 : 1) * near * 3;
    }

    // 試す順を決める（取る数の多い手、成る手、中央へ進む手の順）
    sortMoves(base, n, ply) {
        const order = this.order[ply];
        const keys = this.keys;
        const buf = this.buf;
        for (let i = 0; i < n; i++) {
            const o = base + i * REC;
            keys[i] = buf[o + 2] * 100 + buf[o + 3] * 60 + this.g.CENTER[buf[o + 1]];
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
        const base = ply * this.maxMoves * REC;
        let n;
        if (depth <= 0) {
            // 深さが尽きたら、取る手だけを並べる。なければ、動けるかだけを確かめて点を付ける
            n = this.genJumps(b, color, base);
            if (n === 0) {
                if (this.canStep(b, color)) return this.evaluate(b, color);
                return this.misere ? WIN - ply : -WIN + ply;
            }
        } else n = this.gen(b, color, base);
        // 動かせない側は、ふつうは負け。逆ルールでは勝ち
        if (n === 0) return this.misere ? WIN - ply : -WIN + ply;
        if (ply >= MAX_PLY - 2) return this.evaluate(b, color);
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
        if (ply === 0) this.load(b);
        if (depth === 0) return 1;
        const base = ply * this.maxMoves * REC;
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

// 駒の種類とマスごとの点（赤から見た値。白の駒は負）。盤の大きさ・王の動きごとに1回だけ作る
function valuesOf(g, flying) {
    const at = flying ? 1 : 0;
    if (g.values[at]) return g.values[at];
    const { size, cells, ROW, COL, PLAY, CENTER } = g;
    const values = new Int16Array(5 * cells);
    for (let p = 1; p <= 4; p++) {
        const own = COLOR[p];
        for (const sq of PLAY) {
            let value;
            if (KING[p]) {
                value = (flying ? 300 : 160) + CENTER[sq] * 2;
            } else {
                const r = ROW[sq];
                const advance = own === 1 ? size - 1 - r : r;
                value = 100 + advance * 3 + CENTER[sq];
                if (advance === size - 2) value += 10;       // あと1歩でキング
                if (advance === 0) value += 5;        // 自陣の最後の段を守る駒
                if (COL[sq] === 0 || COL[sq] === size - 1) value -= 2;
            }
            values[p * cells + sq] = own === 1 ? value : -value;
        }
    }
    g.values[at] = values;
    return values;
}

// color の手番から見た局面の点（駒の価値の差）。逆ルールは、駒が少ない方がよいので、価値の差の符号を逆にする
export function evaluate(b, color, misere = false, flying = false) {
    const g = geo(sizeOf(b));
    const { ROW, COL, PLAY } = g;
    const values = valuesOf(g, flying);
    let score = 0;
    let reds = 0;
    let whites = 0;
    for (let i = 0; i < PLAY.length; i++) {
        const sq = PLAY[i];
        const p = b[sq];
        if (!p) continue;
        score += values[p * g.cells + sq];
        if (p & 1) reds++;
        else whites++;
    }
    const mine = color === 1 ? reds : whites;
    const theirs = color === 1 ? whites : reds;
    if (color !== 1) score = -score;
    if (misere) return -score;
    // 駒が少ない終盤で優勢なら、相手の駒へ近づく（逃げ回られて引き分けになるのを減らす）
    if (mine + theirs <= 8 && mine !== theirs) {
        let near = 8;
        for (let i = 0; i < PLAY.length; i++) {
            const a = PLAY[i];
            if (COLOR[b[a]] !== color) continue;
            for (let j = 0; j < PLAY.length; j++) {
                const c = PLAY[j];
                if (COLOR[b[c]] !== 3 - color) continue;
                const dist = Math.max(Math.abs(ROW[a] - ROW[c]), Math.abs(COL[a] - COL[c]));
                if (dist < near) near = dist;
            }
        }
        score += (mine > theirs ? -1 : 1) * near * 3;
    }
    return score;
}

export const toBoard = (board64) => Int8Array.from(board64);

// 手の列の数（確かめ用）
export function perft(board64, color, depth, misere = false, flying = false) {
    return new Searcher(Infinity, sizeOf(board64), misere, flying).perft(toBoard(board64), color, depth);
}

/**
 * 根の手それぞれの点
 * board64：盤（8×8 は64個、10×10 は100個）、color：手番の色、opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit, margin, misere（逆ルール）, flying（とんで来る王） }
 * 戻り値：{ moves（rules.js の手）, scored: [{ index, score }]（index は moves の番号）, depth, nodes }
 *   margin：一番良い手との差がこの範囲の手の点を、正しく求める（それより悪い手は上限だけ分かる）。既定は 1
 */
export function analyze(board64, color, opt) {
    const moves = legalMoves(board64, color, Boolean(opt.flying));
    if (!moves.length) return { moves, scored: [], depth: 0, nodes: 0 };
    const s = new Searcher(Infinity, sizeOf(board64), Boolean(opt.misere), Boolean(opt.flying));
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
                s.load(children[index]);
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
