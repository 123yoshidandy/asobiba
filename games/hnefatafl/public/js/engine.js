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
    // 辺のマス（角を除く）と、各角から辺に沿った並び
    const edges = [];
    const runs = [];
    for (let k = 1; k < n - 1; k++) edges.push(k, (n - 1) * n + k, k * n, k * n + n - 1);
    const lineRuns = (start, step, len) => runs.push({ start, step, len });
    lineRuns(0, 1, n - 1); lineRuns(n - 1, -1, n - 1);                         // 上辺を左から・右から
    lineRuns((n - 1) * n, 1, n - 1); lineRuns(n * n - 1, -1, n - 1);           // 下辺
    lineRuns(0, n, n - 1); lineRuns((n - 1) * n, -n, n - 1);                   // 左辺を上から・下から
    lineRuns(n - 1, n, n - 1); lineRuns(n * n - 1, -n, n - 1);                 // 右辺
    // 角の守り（角ごとに3マスの三角：辺に沿った2つ目のマス2つと、斜めのマス。ここがそろうと、王は角に近づけない）
    const guards = [
        [2, n + 1, 2 * n],
        [n - 3, 2 * n - 2, 3 * n - 1],
        [(n - 3) * n, (n - 2) * n + 1, (n - 1) * n + 2],
        [n * n - 3, (n - 1) * n - 2, (n - 2) * n - 1]
    ];
    // 王の位置・攻め手の距離に使う行と列
    const rowOfSq = new Int8Array(total);
    const colOfSq = new Int8Array(total);
    for (let sq = 0; sq < total; sq++) { rowOfSq[sq] = row(sq); colOfSq[sq] = sq - row(sq) * n; }
    t = { n, total, off, reach, corner, throne, edges, runs, guards, rowOfSq, colOfSq };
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
        for (let i = 0; i < board.length; i++) {
            if (board[i]) this.cnt[board[i]]++;
            if (board[i] === KING) this.king = i;
        }
        this.stk = new Int16Array(4096);
        this.sp = 0;
        this.stamp = new Int32Array(n * n);
        this.stampId = 0;
        this.zone = new Uint8Array(n * n);
    }

    // 駒を動かす。取った駒の数を返す
    make(from, to) {
        const { b, T, stk } = this;
        const piece = b[from];
        const side = piece === ATTACKER ? ATK : DEF;
        b[from] = 0;
        b[to] = piece;
        if (piece === KING) this.king = to;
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
        for (let i = 0; i < k; i++) {
            const v = stk[--this.sp];
            const x = stk[--this.sp];
            b[x] = v;
            this.cnt[v]++;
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

    // side の手を、取る手・王の近く・ほかの順に並べて返す。forced：王の道をふさぐ手（と王の隣に置く手）だけ
    gen(side, forced = false) {
        const { b, T, n } = this;
        const caps = [];
        const near = [];
        const quiet = [];
        const king = this.king;
        const kr = king >= 0 ? T.rowOfSq[king] : 0;
        const kc = king >= 0 ? T.colOfSq[king] : 0;
        const id = this.stampId;
        const total = n * n;
        for (let from = 0; from < total; from++) {
            const piece = b[from];
            if (!piece || (piece === ATTACKER ? ATK : DEF) !== side) continue;
            const isKing = piece === KING;
            for (let d = 0; d < 4; d++) {
                const steps = T.reach[d][from];
                let to = from;
                for (let s = 1; s <= steps; s++) {
                    to += T.off[d];
                    if (b[to] !== 0) break;
                    if (!isKing && (to === T.throne || T.corner[to])) continue;
                    const tr = T.rowOfSq[to];
                    const tc = T.colOfSq[to];
                    const close = Math.abs(tr - kr) + Math.abs(tc - kc);
                    if (forced && this.stamp[to] !== id && close !== 1) continue;
                    // 取れるか（動かす前の盤で調べる。from は挟む線上に来ない）
                    let cap = false;
                    for (let e = 0; e < 4 && !cap && !(isKing && this.unarmed); e++) {
                        if (T.reach[e][to] < 2) continue;
                        const x = to + T.off[e];
                        const v = b[x];
                        if (v === 0 || v === KING || (v === ATTACKER ? ATK : DEF) === side) continue;
                        const y = x + T.off[e];
                        const w = b[y];
                        const own = side === ATK ? w === ATTACKER : (w === DEFENDER || (w === KING && !this.unarmed));
                        if (own || T.corner[y] || (y === T.throne && w === 0)) cap = true;
                    }
                    const mv = (from << 7) | to;
                    if (cap) caps.push(mv);
                    else if (isKing || close <= 2) near.push(mv);
                    else quiet.push(mv);
                }
            }
        }
        return caps.concat(near, quiet);
    }

    // 守り手から見た評価
    evalDef() {
        const { b, T, n, king } = this;
        let score = D_VAL * this.cnt[DEFENDER] - A_VAL * this.cnt[ATTACKER];
        if (king < 0) return score;
        // 辺のうち、角から続けて空いている部分に印を付ける（王がそこへ着けば、角へ向かえる）
        const zone = this.zone;
        for (const e of T.edges) zone[e] = 0;
        for (const run of T.runs) {
            let sq = run.start;
            for (let i = 0; i < run.len; i++) {
                sq += run.step;
                if (b[sq] !== 0) break;
                zone[sq]++;
            }
        }
        // 王が1手で行ける先
        let mobility = 0;
        let threats = 0;
        let fork = 0;
        for (let d = 0; d < 4; d++) {
            const steps = T.reach[d][king];
            let sq = king;
            for (let s = 1; s <= steps; s++) {
                sq += T.off[d];
                if (b[sq] !== 0) break;
                mobility++;
                const z = zone[sq];
                if (z > 0 && !T.corner[sq]) {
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
            if (T.reach[d][king] === 0) { hostile++; continue; }
            const sq = king + T.off[d];
            const v = b[sq];
            if (v === ATTACKER || (v === 0 && (sq === T.throne || T.corner[sq]))) hostile++;
            else if (v === 0) openSq = sq;
        }
        score -= 12 * hostile * hostile;
        if (hostile === 3 && openSq >= 0) score -= 120;
        // 角の守りと、攻め手の集まり
        const kr = T.rowOfSq[king];
        const kc = T.colOfSq[king];
        let guard = 0;
        for (const g of T.guards) {
            const k = (b[g[0]] === ATTACKER ? 1 : 0) + (b[g[1]] === ATTACKER ? 1 : 0) + (b[g[2]] === ATTACKER ? 1 : 0);
            guard += 25 * k + (k === 3 ? 150 : 0);
        }
        score -= guard;
        let spread = 0;
        for (let sq = 0; sq < n * n; sq++) {
            if (b[sq] !== ATTACKER) continue;
            const dist = Math.abs(T.rowOfSq[sq] - kr) + Math.abs(T.colOfSq[sq] - kc);
            spread += dist > 9 ? 9 : dist;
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
        const moves = this.gen(side, forced);
        if (!moves.length) return -(WIN - ply);
        let best = -Infinity;
        const other = 3 - side;
        for (const mv of moves) {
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
    const rootMoves = s.gen(side);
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

