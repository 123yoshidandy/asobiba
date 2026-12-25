/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(n*n)（0 空き／1 橙／2 紫。マスの番号は rules.js と同じ）。手は from*64+to の整数。駒を動かす・戻すを1手ずつ行う
 *
 * 評価（橙・紫のどちらから見ても同じ式。大きいほど自分が有利）
 * - 駒の数：1個 100
 * - 前進度：進んだ列ほど加点（最奥の1つ手前は大きく）。自陣の最後列の駒は、守りとして少し加点
 * - 守り：自分の駒の斜め後ろに味方がいれば加点。取られうる数が守りの数より多ければ減点（取り返せない駒）
 * - 桂馬跳び（knight）では、守り・取られうる数・抜けた駒を桂馬の利きで数え、最奥に一跳びで届く2列を大きく加点する
 * - 脅威：前に相手の駒が（左右1列を含めて）1つもいない駒は、止めにくい「抜けた駒」として、進んだ分だけ加点
 *
 * 探索：アルファベータ法（ネガマックス）。最奥に届く手は最優先、次に取る手。葉では、取る手だけをさらに読む（静止探索）。
 * 相手が次の1手で最奥に届くときは、その駒を取る手以外は負けなので、取る手だけを読む（取れなければ負け）
 * 読む量は深さで決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { ORANGE, VIOLET, KNIGHT_STEPS } from './rules.js';

export const WIN = 100000;
const PIECE = 100;

export const toBoard = (board) => Int8Array.from(board);

const advanceTable = (n, reach = 2) => Array.from({ length: n }, (_, a) => (a === 0 ? 6 : a >= n - reach ? 140 : 4 * a + a * a));

// 評価の準備：盤の大きさごとの表
const tables = new Map();
function tableOf(n) {
    if (!tables.has(n)) tables.set(n, { advance: advanceTable(n), knight: advanceTable(n, 3) });
    return tables.get(n);
}

const stepOf = (p) => (p === ORANGE ? -1 : 1);

// p から見た静的な評価
export function evaluate(b, n, p, knight = false) {
    const table = tableOf(n);
    const advance = knight ? table.knight : table.advance;
    const offsets = knight ? KNIGHT_STEPS : [[1, -1], [1, 1]];   // （前の行数, 横）
    const side = knight ? 2 : 1;   // 抜けた駒を見る、左右の列の幅
    let score = 0;
    for (let sq = 0; sq < n * n; sq++) {
        const c = b[sq];
        if (!c) continue;
        const r = (sq / n) | 0;
        const col = sq - r * n;
        const fw = stepOf(c);
        const adv = c === ORANGE ? n - 1 - r : r;
        let v = PIECE + advance[adv];
        // 守りと、取られうる数
        let def = 0;
        let att = 0;
        for (const [dr, dc] of offsets) {
            const rb = r - fw * dr;
            const rf = r + fw * dr;
            const cc = col + dc;
            if (cc < 0 || cc >= n) continue;
            if (rb >= 0 && rb < n && b[rb * n + cc] === c) def++;
            if (rf >= 0 && rf < n && b[rf * n + cc] === 3 - c) att++;
        }
        v += 3 * def;
        if (att > def) v -= 12 * (att - def);
        // 抜けた駒：前に相手の駒が、左右1列を含めて1つもいない
        let free = true;
        for (let rr = r + fw; rr >= 0 && rr < n && free; rr += fw) {
            for (let cc = Math.max(0, col - side); cc <= Math.min(n - 1, col + side); cc++) {
                if (b[rr * n + cc] === 3 - c) {
                    free = false;
                    break;
                }
            }
        }
        if (free) v += 10 + 6 * adv;
        score += c === p ? v : -v;
    }
    return score;
}

// p の手を、最奥に届く手・取る手・ほかの順に並べて返す（capsOnly：取る手だけ）
export function genMoves(b, n, p, capsOnly = false, knight = false) {
    const goal = [];
    const caps = [];
    const quiet = [];
    const fw = stepOf(p);
    const goalRow = p === ORANGE ? 0 : n - 1;
    const total = n * n;
    // 進んだ駒から先に調べる（よい手が早く見つかり、枝刈りが効く）
    for (let i = 0; i < total; i++) {
        const sq = p === ORANGE ? i : total - 1 - i;
        if (b[sq] !== p) continue;
        const r = (sq / n) | 0;
        const col = sq - r * n;
        if (knight) {
            for (const [dr, dc] of KNIGHT_STEPS) {
                const row = r + fw * dr;
                const cc = col + dc;
                if (row < 0 || row >= n || cc < 0 || cc >= n) continue;
                const to = row * n + cc;
                const v = b[to];
                if (v === p || (capsOnly && !v)) continue;
                (row === goalRow ? goal : v ? caps : quiet).push((sq << 6) | to);
            }
            continue;
        }
        const rr = r + fw;
        if (rr < 0 || rr >= n) continue;
        const base = rr * n;
        const reaches = rr === goalRow;
        for (let dc = -1; dc <= 1; dc++) {
            const cc = col + dc;
            if (cc < 0 || cc >= n) continue;
            const to = base + cc;
            const v = b[to];
            const mv = (sq << 6) | to;
            if (dc === 0) {
                if (v === 0 && !capsOnly) (reaches ? goal : quiet).push(mv);
            } else if (v === 0) {
                if (!capsOnly) (reaches ? goal : quiet).push(mv);
            } else if (v !== p) (reaches ? goal : caps).push(mv);
        }
    }
    return goal.concat(caps, quiet);
}

const fromOf = (mv) => mv >> 6;
const toOf = (mv) => mv & 63;

class Search {
    constructor(b, n, knight = false) {
        this.knight = knight;
        this.b = b;
        this.n = n;
        this.nodes = 0;
        this.count = [0, 0, 0];
        for (let i = 0; i < n * n; i++) if (b[i]) this.count[b[i]]++;
    }

    reachesGoal(mv, p) {
        const row = (toOf(mv) / this.n) | 0;
        return row === (p === ORANGE ? 0 : this.n - 1);
    }

    make(mv, p) {
        const to = toOf(mv);
        const captured = this.b[to];
        this.b[to] = p;
        this.b[fromOf(mv)] = 0;
        if (captured) this.count[captured]--;
        return captured;
    }

    unmake(mv, p, captured) {
        this.b[fromOf(mv)] = p;
        this.b[toOf(mv)] = captured;
        if (captured) this.count[captured]++;
    }

    // 次の1手で最奥に届ける駒が、q（相手）にあるか
    threatens(q) {
        const { b, n } = this;
        const fw = stepOf(q);
        if (this.knight) return genMoves(b, n, q, false, true).some(mv => this.reachesGoal(mv, q));
        const row = q === ORANGE ? 1 : n - 2;   // 最奥の1つ手前の列
        const goal = row + fw;
        for (let col = 0; col < n; col++) {
            if (b[row * n + col] !== q) continue;
            for (let dc = -1; dc <= 1; dc++) {
                const cc = col + dc;
                if (cc < 0 || cc >= n) continue;
                const v = b[goal * n + cc];
                if (dc === 0 ? v === 0 : v !== q) return true;
            }
        }
        return false;
    }

    // 取る手だけを読む。相手が次に最奥へ届くなら、取る手が全部（取れなければ負け）
    quiesce(p, alpha, beta, ply, qd) {
        this.nodes++;
        const q = 3 - p;
        const moves = genMoves(this.b, this.n, p, false, this.knight);
        if (moves.length && this.reachesGoal(moves[0], p)) return WIN - ply;
        if (!moves.length) return -(WIN - ply);
        let list;
        if (this.threatens(q)) {
            list = moves.filter(mv => this.b[toOf(mv)] === q);
            if (!list.length) return -(WIN - ply - 1);
            if (qd < -4) return -(WIN - ply - 1);
        } else {
            const stand = evaluate(this.b, this.n, p, this.knight);
            if (stand >= beta) return stand;
            if (stand > alpha) alpha = stand;
            if (qd <= 0) return stand;
            list = moves.filter(mv => this.b[toOf(mv)] === q);
        }
        let best = -Infinity;
        for (const mv of list) {
            const cap = this.make(mv, p);
            const value = this.count[q] === 0 ? WIN - ply - 1 : -this.quiesce(q, -beta, -alpha, ply + 1, qd - 1);
            this.unmake(mv, p, cap);
            if (value > best) best = value;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best === -Infinity ? evaluate(this.b, this.n, p, this.knight) : best;
    }

    search(p, depth, alpha, beta, ply) {
        if (depth <= 0) return this.quiesce(p, alpha, beta, ply, 3);
        this.nodes++;
        const q = 3 - p;
        const moves = genMoves(this.b, this.n, p, false, this.knight);
        if (!moves.length) return -(WIN - ply);
        if (this.reachesGoal(moves[0], p)) return WIN - ply;
        let best = -Infinity;
        for (const mv of moves) {
            const cap = this.make(mv, p);
            const value = this.count[q] === 0 ? WIN - ply - 1 : -this.search(q, depth - 1, -beta, -alpha, ply + 1);
            this.unmake(mv, p, cap);
            if (value > best) best = value;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best;
    }
}

// color の番の局面を読んで、手の点を出す。{ scored: [{ from, to, score }], nodes }
// opt: depth（読む手数。0 なら静的な評価だけ）、exact（true なら、すべての手を同じ窓で読み、点を正確に出す）
export function analyze(board, n, color, { depth = 1, exact = true, knight = false } = {}) {
    const b = Int8Array.from(board);
    const s = new Search(b, n, knight);
    const moves = genMoves(b, n, color, false, knight);
    const other = 3 - color;
    let alpha = -Infinity;
    const scored = moves.map(mv => {
        const cap = s.make(mv, color);
        let score;
        if (s.reachesGoal(mv, color) || s.count[other] === 0) score = WIN;
        else score = -s.search(other, depth - 1 < 0 ? 0 : depth - 1, -Infinity, exact ? Infinity : -alpha, 1);
        s.unmake(mv, color, cap);
        if (score > alpha) alpha = score;
        return { from: fromOf(mv), to: toOf(mv), score };
    });
    return { scored, nodes: s.nodes };
}

export { VIOLET };
