/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(n*n)（0 空き／1 攻め手／2 守り手／3 王。マスの番号は rules.js と同じ）。陣営は 1 攻め手／2 守り手。
 * 手は from*128+to の整数。駒を動かす・戻すを1手ずつ行う（取った駒は戻すときに復元する）。ルールは rules.js と同じ
 *
 * 評価（守り手から見て出し、攻め手の番なら符号を逆にする。大きいほど守り手が有利）
 * - 駒の数：攻め手1個 100・守り手1個 200
 * - 王の自由度：王が1手で行ける先の数。行った先から、角へ続く辺が空いている（次に角へ向かえる）先の数
 * - 角への道：王が行ける先に、両方の角へ空いた辺（二股）があれば大きく加点
 * - 包囲：王の隣の敵（攻め手・壁・角・空の玉座）の数。3つ囲まれ、残る1つが空きなら大きく減点
 * - 角の守り：各角の「三角」（辺に沿った2つ目のマス2つと、斜めのマス）に攻め手がいれば加点（3つそろうと角が塞がる）
 * - 攻め手が王の近くに集まるほど攻め手に加点
 *
 * 探索：アルファベータ法（ネガマックス）。守り手の番に、王が1手で角に着けるなら勝ち。攻め手の番に王が1手で角に着けるときは、
 * その道をふさぐ手（と王の隣に置く手）だけを読む（読む深さを減らさない延長。ふさげなければ負け）。
 * 読む量は深さと探索する節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { ATK, DEF, ATTACKER, DEFENDER, KING } from './rules.js';

export const WIN = 100000;
const A_VAL = 100;
const D_VAL = 200;

export const toBoard = (board) => Int8Array.from(board);
export const encode = (from, to) => (from << 7) | to;
const fromOf = (mv) => mv >> 7;
const toOf = (mv) => mv & 127;

// 盤の大きさごとの表
const tables = new Map();
function tableOf(n) {
    let t = tables.get(n);
    if (t) return t;
    const total = n * n;
    const off = [-n, n, -1, 1];
    // reach[d][sq]：sq から向き d に、盤の中で進める最大の数
    const reach = [0, 1, 2, 3].map(() => new Int8Array(total));
    const row = (sq) => (sq / n) | 0;
    for (let sq = 0; sq < total; sq++) {
        const r = row(sq);
        const c = sq - r * n;
        reach[0][sq] = r;
        reach[1][sq] = n - 1 - r;
        reach[2][sq] = c;
        reach[3][sq] = n - 1 - c;
    }
    const corner = new Uint8Array(total);
    [0, n - 1, n * (n - 1), total - 1].forEach(sq => { corner[sq] = 1; });
    const m = (n - 1) / 2;
    const throne = m * n + m;
    // 角の守り（角ごとに3マスの三角：辺に沿った2つ目のマス2つと、斜めのマス。ここがそろうと、王は角に近づけない）
    const guards = [
        [2, n + 1, 2 * n],
        [n - 3, 2 * n - 2, 3 * n - 1],
        [(n - 3) * n, (n - 2) * n + 1, (n - 1) * n + 2],
        [n * n - 3, (n - 1) * n - 2, (n - 2) * n - 1]
    ];
    // 辺のマス（角を除く）ごとに、両側の角へ向かう1歩と、角の手前まで（自分を含む）の数
    const sides = new Array(total).fill(null);
    for (let k = 1; k < n - 1; k++) {
        sides[k] = sides[(n - 1) * n + k] = [-1, k, 1, n - 1 - k];
        sides[k * n] = sides[k * n + n - 1] = [-n, k, n, n - 1 - k];
    }
    // 王の位置・攻め手の距離に使う行と列
    const rowOfSq = new Int8Array(total);
    const colOfSq = new Int8Array(total);
    for (let sq = 0; sq < total; sq++) { rowOfSq[sq] = row(sq); colOfSq[sq] = sq - row(sq) * n; }
    // 読みの内側で何度も引く表：向きごとの進める数（sq*4+d）、2マスの縦横の距離（a*total+b。9 で頭打ちにしたものも）、王だけが止まれるマス
    const steps = new Int8Array(total * 4);
    for (let sq = 0; sq < total; sq++) for (let d = 0; d < 4; d++) steps[sq * 4 + d] = reach[d][sq];
    const dist = new Uint8Array(total * total);
    const capped = new Uint8Array(total * total);
    for (let a = 0; a < total; a++) {
        for (let b = 0; b < total; b++) {
            const v = Math.abs(rowOfSq[a] - rowOfSq[b]) + Math.abs(colOfSq[a] - colOfSq[b]);
            dist[a * total + b] = v;
            capped[a * total + b] = v > 9 ? 9 : v;
        }
    }
    const restricted = Uint8Array.from(corner);
    restricted[throne] = 1;
    const guardCells = Int16Array.from(guards.flat());
    t = { n, total, off, reach, steps, dist, capped, restricted, corner, throne, sides, guardCells, rowOfSq, colOfSq };
    tables.set(n, t);
    return t;
}

class Search {
    constructor(board, n, nodeLimit = Infinity, unarmed = false) {
        this.unarmed = unarmed;   // 丸腰の王（王は取りに加わらない）
        this.b = board;
        this.n = n;
        this.T = tableOf(n);
        this.nodes = 0;
        this.limit = nodeLimit;
        this.aborted = false;
        this.cnt = [0, 0, 0, 0];
        this.king = -1;
        // 陣営ごとの駒の位置（1マス1ビット。王は守り手の側）
        this.occ = [null, new Int32Array(4), new Int32Array(4)];
        for (let i = 0; i < board.length; i++) {
            if (board[i]) {
                this.cnt[board[i]]++;
                this.occ[board[i] === ATTACKER ? ATK : DEF][i >> 5] |= 1 << i;
            }
            if (board[i] === KING) this.king = i;
        }
        this.stk = new Int16Array(4096);
        this.sp = 0;
        this.stamp = new Int32Array(n * n);
        this.stampId = 0;
        this.capMark = new Int32Array(n * n);
        this.capId = 0;
        this.bufs = [];           // 読む深さごとの手の置き場
    }

    // 駒を動かす。取った駒の数を返す
    make(from, to) {
        const { b, T, stk } = this;
        const piece = b[from];
        const side = piece === ATTACKER ? ATK : DEF;
        b[from] = 0;
        b[to] = piece;
        if (piece === KING) this.king = to;
        const mine = this.occ[side];
        mine[from >> 5] ^= 1 << from;
        mine[to >> 5] ^= 1 << to;
        let k = 0;
        for (let d = 0; d < 4; d++) {
            if (piece === KING && this.unarmed) break;
            if (T.reach[d][to] < 2) continue;
            const x = to + T.off[d];
            const v = b[x];
            if (v === 0 || v === KING || (v === ATTACKER ? ATK : DEF) === side) continue;
            const y = x + T.off[d];
            const w = b[y];
            const own = side === ATK ? w === ATTACKER : (w === DEFENDER || (w === KING && !this.unarmed));
            if (own || T.corner[y] || (y === T.throne && w === 0)) {
                stk[this.sp++] = x;
                stk[this.sp++] = v;
                b[x] = 0;
                this.cnt[v]--;
                this.occ[3 - side][x >> 5] ^= 1 << x;
                k++;
            }
        }
        return k;
    }

    unmake(from, to, k) {
        const { b, stk } = this;
        const piece = b[to];
        b[from] = piece;
        b[to] = 0;
        if (piece === KING) this.king = from;
        const side = piece === ATTACKER ? ATK : DEF;
        const mine = this.occ[side];
        mine[from >> 5] ^= 1 << from;
        mine[to >> 5] ^= 1 << to;
        for (let i = 0; i < k; i++) {
            const v = stk[--this.sp];
            const x = stk[--this.sp];
            b[x] = v;
            this.cnt[v]++;
            this.occ[3 - side][x >> 5] ^= 1 << x;
        }
    }

    // 攻め手が to に動かした直後、王が取られているか
    kingCaptured(to) {
        const { b, T, king } = this;
        if (king < 0) return false;
        const dr = T.rowOfSq[to] - T.rowOfSq[king];
        const dc = T.colOfSq[to] - T.colOfSq[king];
        if (Math.abs(dr) + Math.abs(dc) !== 1) return false;
        // 7×7：玉座の外の王は、2方向の挟みで取れる
        if (this.n === 7 && king !== T.throne) {
            const r = T.rowOfSq[king] - dr;
            const c = T.colOfSq[king] - dc;
            if (r < 0 || r >= 7 || c < 0 || c >= 7) return false;
            const sq = r * 7 + c;
            return b[sq] === ATTACKER || (b[sq] === 0 && (sq === T.throne || T.corner[sq] === 1));
        }
        for (let d = 0; d < 4; d++) {
            if (T.reach[d][king] === 0) continue;
            const sq = king + T.off[d];
            const v = b[sq];
            if (v === ATTACKER) continue;
            if (v === 0 && (sq === T.throne || T.corner[sq])) continue;
            return false;
        }
        return true;
    }

    // 王が1手で着ける角の数。着ける道の途中のマスに印を付ける（this.stampId と同じ値）
    openCorners() {
        const { b, T, king } = this;
        if (king < 0) return 0;
        // 角へまっすぐ行けるのは、王が外周の列か段にいるときだけ
        const r = T.rowOfSq[king];
        const c = T.colOfSq[king];
        if (r > 0 && r < T.n - 1 && c > 0 && c < T.n - 1) return 0;
        let count = 0;
        const id = ++this.stampId;
        for (let d = 0; d < 4; d++) {
            const steps = T.reach[d][king];
            let sq = king;
            let s = 1;
            for (; s <= steps; s++) {
                sq += T.off[d];
                if (b[sq] !== 0) break;
            }
            if (s > steps && T.corner[sq]) {
                count++;
                let q = king;
                for (let i = 1; i < steps; i++) {
                    q += T.off[d];
                    this.stamp[q] = id;
                }
            }
        }
        return count;
    }

    // side の駒が止まると取りになるマスに印を付ける（動かす駒は、挟む線の上には来ないので、動かす元に関係しない）
    markCaptures(side) {
        const { b, T, capMark } = this;
        const id = ++this.capId;
        const enemies = this.occ[3 - side];
        for (let w4 = 0; w4 < 4; w4++) {
            for (let bits = enemies[w4]; bits; bits &= bits - 1) {
                const x = (w4 << 5) + 31 - Math.clz32(bits & -bits);
                if (b[x] === KING) continue;
                for (let e = 0; e < 4; e++) {
                    if (T.reach[e][x] === 0 || T.reach[e ^ 1][x] === 0) continue;
                    const y = x + T.off[e];
                    const w = b[y];
                    const own = side === ATK ? w === ATTACKER : (w === DEFENDER || (w === KING && !this.unarmed));
                    if (own || T.corner[y] || (y === T.throne && w === 0)) capMark[x - T.off[e]] = id;
                }
            }
        }
        return id;
    }

    // side の手を、取る手・王の近く・ほかの順に並べて返す（返り値は、手の置き場と数）。forced：王の道をふさぐ手（と王の隣に置く手）だけ
    gen(side, ply, forced = false) {
        const { b, T, capMark } = this;
        const buf = this.bufs[ply] ??= { moves: new Int16Array(1024), near: new Int16Array(1024), quiet: new Int16Array(1024), count: 0 };
        const { moves, near, quiet } = buf;
        let caps = 0;
        let nears = 0;
        let quiets = 0;
        const king = this.king;
        const { total, off, dist, restricted, steps: reach } = T;
        const around = (king >= 0 ? king : 0) * total;   // 王からの距離の表の行
        const stamp = this.stamp;
        const id = this.stampId;
        const capId = this.markCaptures(side);
        const own = this.occ[side];
        for (let w4 = 0; w4 < 4; w4++) {
            for (let bits = own[w4]; bits; bits &= bits - 1) {
                const from = (w4 << 5) + 31 - Math.clz32(bits & -bits);
                const isKing = from === king;
                const harmless = isKing && this.unarmed;
                for (let d = 0; d < 4; d++) {
                    const steps = reach[from * 4 + d];
                    const step = off[d];
                    let to = from;
                    for (let s = 1; s <= steps; s++) {
                        to += step;
                        if (b[to] !== 0) break;
                        if (!isKing && restricted[to] !== 0) continue;
                        const close = dist[around + to];
                        if (forced && stamp[to] !== id && close !== 1) continue;
                        const mv = (from << 7) | to;
                        if (capMark[to] === capId && !harmless) moves[caps++] = mv;
                        else if (isKing || close <= 2) near[nears++] = mv;
                        else quiet[quiets++] = mv;
                    }
                }
            }
        }
        for (let i = 0; i < nears; i++) moves[caps++] = near[i];
        for (let i = 0; i < quiets; i++) moves[caps++] = quiet[i];
        buf.count = caps;
        return buf;
    }

    // 辺のマス sq へ、何個の角から空いたまま続いているか（0〜2）
    zoneOf(sq) {
        const side = this.T.sides[sq];
        if (side === null) return 0;
        const { b } = this;
        let z = 0;
        for (let i = 0; i < 4; i += 2) {
            const step = side[i];
            let x = sq;
            let k = side[i + 1];
            while (k > 0 && b[x] === 0) { x += step; k--; }
            if (k === 0) z++;
        }
        return z;
    }

    // 守り手から見た評価
    evalDef() {
        const { b, T, king } = this;
        let score = D_VAL * this.cnt[DEFENDER] - A_VAL * this.cnt[ATTACKER];
        if (king < 0) return score;
        // 王が1手で行ける先
        let mobility = 0;
        let threats = 0;
        let fork = 0;
        const { off, sides, steps: reach } = T;
        for (let d = 0; d < 4; d++) {
            const steps = reach[king * 4 + d];
            const step = off[d];
            let sq = king;
            for (let s = 1; s <= steps; s++) {
                sq += step;
                if (b[sq] !== 0) break;
                mobility++;
                if (sides[sq] === null) continue;
                const z = this.zoneOf(sq);
                if (z > 0) {
                    threats++;
                    if (z > fork) fork = z;
                }
            }
        }
        score += 3 * Math.min(mobility, 16) + 40 * Math.min(threats, 4) + (fork >= 2 ? 160 : 0);
        // 包囲：王の隣の、攻め手・壁・角・空の玉座
        let hostile = 0;
        let openSq = -1;
        for (let d = 0; d < 4; d++) {
            if (reach[king * 4 + d] === 0) { hostile++; continue; }
            const sq = king + off[d];
            const v = b[sq];
            if (v === ATTACKER || (v === 0 && T.restricted[sq] !== 0)) hostile++;
            else if (v === 0) openSq = sq;
        }
        score -= 12 * hostile * hostile;
        if (hostile === 3 && openSq >= 0) score -= 120;
        // 角の守りと、攻め手の集まり
        const { guardCells, capped } = T;
        let guard = 0;
        for (let i = 0; i < 12; i += 3) {
            const k = (b[guardCells[i]] === ATTACKER ? 1 : 0) + (b[guardCells[i + 1]] === ATTACKER ? 1 : 0) + (b[guardCells[i + 2]] === ATTACKER ? 1 : 0);
            guard += 25 * k + (k === 3 ? 150 : 0);
        }
        score -= guard;
        let spread = 0;
        const around = king * T.total;
        const attackers = this.occ[ATK];
        for (let w4 = 0; w4 < 4; w4++) {
            for (let bits = attackers[w4]; bits; bits &= bits - 1) {
                const sq = (w4 << 5) + 31 - Math.clz32(bits & -bits);
                spread += capped[around + sq];
            }
        }
        score += spread;
        return score;
    }

    evaluate(side) {
        const v = this.evalDef();
        return side === DEF ? v : -v;
    }

    search(side, depth, alpha, beta, ply) {
        if (++this.nodes > this.limit) {
            this.aborted = true;
            return 0;
        }
        const open = this.openCorners();
        let forced = false;
        if (open > 0) {
            if (side === DEF) return WIN - ply;
            forced = true;
        }
        if (depth <= 0 && !forced) return this.evaluate(side);
        const { moves, count } = this.gen(side, ply, forced);
        if (!count) return -(WIN - ply);
        let best = -Infinity;
        const other = 3 - side;
        for (let i = 0; i < count; i++) {
            const mv = moves[i];
            const from = fromOf(mv);
            const to = toOf(mv);
            const k = this.make(from, to);
            let value;
            if (side === ATK && this.kingCaptured(to)) value = WIN - ply - 1;
            else value = -this.search(other, depth - 1, -beta, -alpha, ply + 1);
            this.unmake(from, to, k);
            if (this.aborted) return 0;
            if (value > best) best = value;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best;
    }
}

// side の番の局面を読んで、手の点を出す。{ scored: [{ from, to, score }], nodes, depth }
// opt: depth（読む手数。0 なら静的な評価だけ）、exact（true なら、すべての手を同じ窓で読み、点を正確に出す）、
//      unarmed（丸腰の王）、nodeLimit（探索する節の数の上限。深さを 1 から増やしながら読み、上限を超えたら、最後に読み切れた深さの結果を返す）
export function analyze(board, n, side, { depth = 1, exact = true, nodeLimit = Infinity, unarmed = false } = {}) {
    const b = Int8Array.from(board);
    const s = new Search(b, n, nodeLimit, unarmed);
    const T = s.T;
    let result = null;
    let order = null;
    const root = s.gen(side, 0);
    const rootMoves = Array.from(root.moves.subarray(0, root.count));
    const first = depth > 0 && nodeLimit !== Infinity ? 1 : Math.max(depth, 1);
    for (let d = first; d <= Math.max(depth, 1); d++) {
        const moves = order ? order.map(o => encode(o.from, o.to)) : rootMoves;
        let alpha = -Infinity;
        const scored = [];
        s.aborted = false;
        for (const mv of moves) {
            const from = fromOf(mv);
            const to = toOf(mv);
            const k = s.make(from, to);
            let score;
            if (side === DEF && s.b[to] === KING && T.corner[to]) score = WIN;
            else if (side === ATK && s.kingCaptured(to)) score = WIN;
            else score = -s.search(3 - side, d - 1 < 0 ? 0 : d - 1, -Infinity, exact ? Infinity : -alpha, 1);
            s.unmake(from, to, k);
            if (s.aborted) break;
            if (score > alpha) alpha = score;
            scored.push({ from, to, score });
        }
        if (s.aborted) break;
        // 次の深さは、よかった手から読む
        scored.sort((x, y) => y.score - x.score);
        result = scored;
        order = scored;
        if (scored.length && scored[0].score >= WIN - 50) break;
    }
    if (!result) {
        // 1手も読み切れなかった（上限が小さすぎる）ときは、静的な評価で並べる
        result = rootMoves.map(mv => ({ from: fromOf(mv), to: toOf(mv), score: 0 }));
    }
    return { scored: result, nodes: s.nodes };
}

// 手 {from, to} を指した後の局面の盤（Int8Array）。取る駒を除いて返す
export function boardAfter(board, n, from, to, unarmed = false) {
    const b = Int8Array.from(board);
    const s = new Search(b, n, Infinity, unarmed);
    s.make(from, to);
    return b;
}

