/**
 * CPU の読みの部品（DOM に依存しない）
 * 速さのため、盤を縁つきの (n+2)×(n+2)（8×8 なら 10×10）で持ち、置く・戻すを石の山（stack）で行う
 * 盤の大きさ n は、盤の長さから決める（6・8・10）
 * 0 空き／1 黒／2 白／3 縁
 *
 * - 中盤：アルファベータ法（ネガマックス）。点はマスの重みの表＋置ける数（着手可能数）の差＋角まわり
 * - 終盤：残りの空きが決めた数以下なら、最後まで読み切って石の差を出す（置けるマスの少ない順に試す）
 * - どちらも、読む深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 * - ミゼール（opt.misere）：石の少ない方が勝ち。終局の点（石の差の向き）と、読みの先の見立てを反転する
 */

import { HEX_SIZE, HEX_CORNERS, inHex } from './rules.js';

export const WIN = 100000;
const DEFAULT_SIZE = 8;

// 縁から数えた距離（0 が縁。3 以上は同じ）の組ごとのマスの重み（角は大きく、角の隣は小さく）。8×8 では従来の表と同じになる
const WEIGHT_BY_DEPTH = { '0,0': 100, '0,1': -25, '0,2': 10, '0,3': 5, '1,1': -45, '1,2': -2, '1,3': -2, '2,2': 1, '2,3': 1, '3,3': 0 };

// 盤の大きさごとの形（添字の変換・重み・試す順・角まわり）。一度作ったら使い回す
const GEOS = new Map();

// 六角の盤（9×9 のうち61マス）の重み：角と辺を少しだけ良く見る。
// 6方向だけなので置ける所がなくなりやすく、角より「置ける数の差」が勝敗を決める（角を重くすると、でたらめに打つ相手に負けることがあった）
const HEX_CORNER = 12;
const HEX_EDGE = 3;
const HEX_MOBILITY = 12;
function hexWeight(r, c) {
    if (HEX_CORNERS.includes(r * HEX_SIZE + c)) return HEX_CORNER;
    const ring = Math.max(Math.abs(r - 4), Math.abs(c - 4), Math.abs(r - c));
    return ring === 4 ? HEX_EDGE : 0;
}

// gravity：石は下が空いていないマスにだけ置ける（below は下のマスまでの添字の差。重力がなければ 0）
function geoOf(n, gravity = false) {
    const key = gravity ? -n : n;
    let geo = GEOS.get(key);
    if (geo) return geo;
    const hex = n === HEX_SIZE;
    const stride = n + 2;
    const cells = n * n;
    const toIdx = (sq) => (Math.floor(sq / n) + 1) * stride + (sq % n) + 1;
    const toSq = (idx) => (Math.floor(idx / stride) - 1) * n + (idx % stride) - 1;
    const table = Array.from({ length: cells }, (_, sq) => {
        const r = Math.floor(sq / n);
        const c = sq % n;
        if (hex) return hexWeight(r, c);
        const dr = Math.min(3, r, n - 1 - r);
        const dc = Math.min(3, c, n - 1 - c);
        return WEIGHT_BY_DEPTH[`${Math.min(dr, dc)},${Math.max(dr, dc)}`];
    });
    const weight = new Int16Array(stride * stride);
    table.forEach((w, sq) => { weight[toIdx(sq)] = w; });
    // 角と、その隣（C・X）の組。角が埋まったら、隣の減点はなくす
    const last = n - 1;
    const corners = hex ? HEX_CORNERS.map(sq => {
        const r = Math.floor(sq / n);
        const c = sq % n;
        const near = [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, 0], [1, 1]]
            .map(([dr, dc]) => [r + dr, c + dc])
            .filter(([y, x]) => y >= 0 && y < n && x >= 0 && x < n && inHex(y, x))
            .map(([y, x]) => y * n + x);
        return [sq, ...near].map(toIdx);
    }) : [
        [0, 1, n, n + 1],
        [last, last - 1, last + n, last + n - 1],
        [last * n, last * n + 1, (last - 1) * n, (last - 1) * n + 1],
        [cells - 1, cells - 2, cells - 1 - n, cells - 2 - n]
    ].map(g => g.map(toIdx));
    // 試す順：重みの大きいマスから（枝刈りが効く）
    const order = table.map((w, sq) => [w, sq]).sort((a, b) => b[0] - a[0]).map(([, sq]) => toIdx(sq));
    const dirs = hex ? [-stride - 1, -stride, -1, 1, stride, stride + 1] : [-stride - 1, -stride, -stride + 1, -1, 1, stride - 1, stride, stride + 1];
    geo = { n, cells, stride, dirs, toIdx, toSq, weight, corners, order, below: gravity ? stride : 0 };
    GEOS.set(key, geo);
    return geo;
}

const sizeOf = (board) => Math.round(Math.sqrt(board.length));

export function toBoard(board, n = sizeOf(board)) {
    const geo = geoOf(n);
    const b = new Int8Array(geo.stride * geo.stride).fill(3);
    board.forEach((s, sq) => { b[geo.toIdx(sq)] = s; });
    return b;
}

function canMove(b, idx, me, opp, dirs, below = 0) {
    if (b[idx] !== 0 || (below && b[idx + below] === 0)) return false;
    for (let d = 0; d < dirs.length; d++) {
        const dir = dirs[d];
        let i = idx + dir;
        if (b[i] !== opp) continue;
        i += dir;
        while (b[i] === opp) i += dir;
        if ((b[i] & 3) === me) return true;
    }
    return false;
}

// 置く。返した石を stack[top..] に積み、返した数を返す（0 なら置けない。盤は変えない）
function doMove(b, idx, me, opp, stack, top, dirs) {
    let n = 0;
    for (let d = 0; d < dirs.length; d++) {
        const dir = dirs[d];
        let i = idx + dir;
        let k = 0;
        while (b[i] === opp) { i += dir; k++; }
        if (k && (b[i] & 3) === me) {
            i = idx + dir;
            while (b[i] === opp) { b[i] = me; stack[top + n++] = i; i += dir; }
        }
    }
    if (n) b[idx] = me;
    return n;
}

function undoMove(b, idx, opp, stack, top, n) {
    b[idx] = 0;
    for (let k = 0; k < n; k++) b[stack[top + k]] = opp;
}

function mobility(b, me, opp, geo) {
    let n = 0;
    for (let k = 0; k < geo.cells; k++) if (canMove(b, geo.order[k], me, opp, geo.dirs, geo.below)) n++;
    return n;
}

function discDiff(b, me, geo) {
    let d = 0;
    for (let k = 0; k < geo.cells; k++) {
        const s = b[geo.order[k]];
        if (s && s !== 3) d += (s & 3) === me ? 1 : -1;  // 3 は縁と穴。4以上は返されない石（下の2ビットが色）
    }
    return d;
}

// 手番 me から見た局面の点
// ミゼールは、マスの重みを逆にし（角は取られると返らない石になり、少ない方が勝ちでは重荷になる）、石の差も少ない方を良しとする。
// 置ける数の差だけは同じ向きに数える（選べる手が多いほど、石を増やす手を避けられる）
export function evaluate(b, me, opp, n = DEFAULT_SIZE, misere = false, gravity = false) {
    const geo = geoOf(n, gravity);
    const { order, weight, corners } = geo;
    let score = 0;
    let discs = 0;
    for (let k = 0; k < geo.cells; k++) {
        const idx = order[k];
        const s = b[idx];
        if ((s & 3) === me && s !== 3) { score += weight[idx]; discs++; }
        else if ((s & 3) === opp && s !== 3) { score -= weight[idx]; discs--; }
    }
    // 角が埋まっていれば、その隣の重みは消す（足しすぎた分を戻す）
    for (let g = 0; g < corners.length; g++) {
        const [corner, ...near] = corners[g];
        if (!b[corner]) continue;
        for (const idx of near) {
            if ((b[idx] & 3) === me && b[idx] !== 3) score -= weight[idx];
            else if ((b[idx] & 3) === opp && b[idx] !== 3) score += weight[idx];
        }
    }
    const mobilityDiff = mobility(b, me, opp, geo) - mobility(b, opp, me, geo);
    if (misere) return -score / 2 - 4 * discs + 6 * mobilityDiff;
    if (n === HEX_SIZE) return score + discs + HEX_MOBILITY * mobilityDiff;
    return score + 8 * mobilityDiff;
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(limit, geo, misere) {
        this.nodes = 0;
        this.limit = limit;
        this.geo = geo;
        this.misere = misere;
        this.stack = new Int16Array(geo.cells * geo.cells);
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // 終局の石の差（手番 me から見て、勝っていれば正。ミゼールは少ない方が勝ちなので向きが逆）
    margin(b, me) {
        const d = discDiff(b, me, this.geo);
        return this.misere ? -d : d;
    }

    finalScore(b, me) {
        const d = this.margin(b, me);
        return d > 0 ? WIN + d : d < 0 ? -WIN + d : 0;
    }

    // 中盤の読み
    midgame(b, me, opp, depth, alpha, beta, passed, top) {
        this.tick();
        const { geo } = this;
        if (depth === 0) return evaluate(b, me, opp, geo.n, this.misere, geo.below > 0);
        let best = -Infinity;
        let moved = false;
        for (let k = 0; k < geo.cells; k++) {
            const idx = geo.order[k];
            if (b[idx] !== 0 || (geo.below && b[idx + geo.below] === 0)) continue;
            const n = doMove(b, idx, me, opp, this.stack, top, geo.dirs);
            if (!n) continue;
            moved = true;
            const v = -this.midgame(b, opp, me, depth - 1, -beta, -alpha, false, top + n);
            undoMove(b, idx, opp, this.stack, top, n);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        if (!moved) {
            if (passed) return this.finalScore(b, me);
            return -this.midgame(b, opp, me, depth, -beta, -alpha, true, top);
        }
        return best;
    }

    // 終盤の読み切り（石の差。勝ち負けの点は付けない）
    endgame(b, me, opp, alpha, beta, passed, top, empties) {
        this.tick();
        const { geo } = this;
        // 試す手を集める。空きが多いうちは、相手の置ける数の少ない順に並べる
        const list = [];
        for (let k = 0; k < geo.cells; k++) {
            const idx = geo.order[k];
            if (b[idx] === 0 && canMove(b, idx, me, opp, geo.dirs, geo.below)) list.push(idx);
        }
        if (!list.length) {
            if (passed) return this.margin(b, me);
            return -this.endgame(b, opp, me, -beta, -alpha, true, top, empties);
        }
        if (empties > 6 && list.length > 1) {
            const keyed = list.map(idx => {
                const n = doMove(b, idx, me, opp, this.stack, top, geo.dirs);
                const m = mobility(b, opp, me, geo);
                undoMove(b, idx, opp, this.stack, top, n);
                return [m, idx];
            });
            keyed.sort((x, y) => x[0] - y[0]);
            for (let i = 0; i < keyed.length; i++) list[i] = keyed[i][1];
        }
        let best = -Infinity;
        for (const idx of list) {
            const n = doMove(b, idx, me, opp, this.stack, top, geo.dirs);
            const v = empties === 1 ? this.margin(b, me) : -this.endgame(b, opp, me, -beta, -alpha, false, top + n, empties - 1);
            undoMove(b, idx, opp, this.stack, top, n);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }
}

/**
 * 根の手それぞれの点
 * board：盤（長さから大きさを決める）、color：手番の色、opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit, exact（読み切る空きの数）, exactLimit, misere（少ない方が勝ち） }
 * 戻り値：{ scored: [{ sq, score }], depth, exact（読み切ったか）, nodes }
 *   読み切ったとき、score は石の差（勝ちなら WIN を足す。ミゼールは、少ない方が勝ちの向き）。中盤では局面の点
 */
export function analyze(board, color, opt) {
    const me = color;
    const opp = 3 - color;
    const geo = geoOf(sizeOf(board), Boolean(opt.gravity));
    const misere = Boolean(opt.misere);
    const b = toBoard(board, geo.n);
    const roots = [];
    for (let k = 0; k < geo.cells; k++) if (canMove(b, geo.order[k], me, opp, geo.dirs, geo.below)) roots.push(geo.order[k]);
    if (!roots.length) return { scored: [], depth: 0, exact: false, nodes: 0 };
    const empties = board.filter(s => s === 0).length;
    let nodes = 0;

    // 終盤：読み切る
    if (empties <= opt.exact) {
        const s = new Searcher(opt.exactLimit ?? Infinity, geo, misere);
        try {
            let alpha = -Infinity;
            const scored = roots.map(idx => {
                const n = doMove(b, idx, me, opp, s.stack, 0, geo.dirs);
                // 一番良い手より 1 以上悪い手は、上限だけ分かればよい
                const v = -s.endgame(b, opp, me, -Infinity, -alpha + 1, false, n, empties - 1);
                undoMove(b, idx, opp, s.stack, 0, n);
                if (v > alpha) alpha = v;
                return { sq: geo.toSq(idx), score: v > 0 ? WIN + v : v < 0 ? -WIN + v : 0 };
            });
            return { scored, depth: empties, exact: true, nodes: s.nodes };
        } catch (error) {
            if (error !== ABORT) throw error;
            // 読み切れなかった。途中の盤を作り直して、中盤の読みに切り替える
            nodes += s.nodes;
            b.set(toBoard(board, geo.n));
        }
    }

    // 中盤：決めた深さまでは必ず読み、そのあとは上限まで1手ずつ深くする
    // 読み切りをあきらめたときは、そこで読んだ局面の数も上限に数える（読み切りと中盤の読みを足して長くならないように）
    let scored = roots.map(idx => ({ idx, score: 0 }));
    let reached = 0;
    const s = new Searcher(Infinity, geo, misere);
    s.nodes = nodes;
    for (let d = 1; d <= (opt.maxDepth ?? opt.depth); d++) {
        s.limit = d > opt.depth ? (opt.nodeLimit ?? Infinity) : Infinity;
        const order = [...scored].sort((x, y) => y.score - x.score);
        let alpha = -Infinity;
        try {
            scored = order.map(({ idx }) => {
                const n = doMove(b, idx, me, opp, s.stack, 0, geo.dirs);
                const v = -s.midgame(b, opp, me, d - 1, -Infinity, -alpha + (opt.margin ?? 1), false, n);
                undoMove(b, idx, opp, s.stack, 0, n);
                if (v > alpha) alpha = v;
                return { idx, score: v };
            });
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            // 途中の読みは捨てる（盤は stack から戻っていないので、作り直す）
            b.set(toBoard(board, geo.n));
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored: scored.map(({ idx, score }) => ({ sq: geo.toSq(idx), score })), depth: reached, exact: false, nodes: s.nodes };
}

// 確かめ用：枝刈りなしで最後まで読んだ石の差（テストで読み切りの正しさを比べる。ミゼールは少ない方が勝ちの向き）
export function bruteForce(board, color, { misere = false, gravity = false } = {}) {
    const geo = geoOf(sizeOf(board), gravity);
    const b = toBoard(board, geo.n);
    const stack = new Int16Array(geo.cells * geo.cells);
    const margin = (me) => (misere ? -discDiff(b, me, geo) : discDiff(b, me, geo));
    const walk = (me, opp, passed, top) => {
        let best = -Infinity;
        for (let k = 0; k < geo.cells; k++) {
            const idx = geo.order[k];
            if (b[idx] !== 0 || (geo.below && b[idx + geo.below] === 0)) continue;
            const n = doMove(b, idx, me, opp, stack, top, geo.dirs);
            if (!n) continue;
            const v = -walk(opp, me, false, top + n);
            undoMove(b, idx, opp, stack, top, n);
            if (v > best) best = v;
        }
        if (best === -Infinity) return passed ? margin(me) : -walk(opp, me, true, top);
        return best;
    };
    return walk(color, 3 - color, false, 0);
}

export { canMove, doMove, geoOf };
