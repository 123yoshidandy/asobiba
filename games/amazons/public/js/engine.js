/**
 * CPU の評価と読み（DOM に依存しない。盤は Int8Array：0 空き／1 朱／2 白／3 矢）
 *
 * 1手は「女王の動き先 × 矢の先」で、10×10 の序盤は 1000 手を超える。そこで、全部の手を深く読むのではなく、
 *   (1) 女王の動き先ごとに、動かしただけの盤を評価する（100 通りほど）
 *   (2) 評価の高い動き先だけに、矢の先をすべて試して評価する
 * という2段で、評価の高い手だけを候補に絞る。読みは、その候補を深さと幅で打ち切るアルファベータ法（ネガマックス）。時間は使わない（評価した回数の上限で打ち切る）
 *
 * 評価は、領域（そのマスに先に着けるのはどちらか）を数える：
 *   ・クイーンの動きで先に着けるマス（女王が1手で滑れる）、王の動きで先に着けるマス（1マスずつ）。同じ手数なら、手番の側が先
 *   ・近いマスほど大きい点（2 の -距離 乗）と、女王の動き先の数（動ける余地）
 * 動かせる女王がない側は、負け（WIN）
 */

export const WIN = 100000;

const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
const geoms = new Map();

// 盤の大きさごとの、マスから8方向への「線」の表と、作業用の配列
export function geom(n) {
    let g = geoms.get(n);
    if (g) return g;
    const cells = n * n;
    const rays = new Array(cells * 8);
    for (let sq = 0; sq < cells; sq++) {
        const r0 = Math.floor(sq / n);
        const c0 = sq % n;
        DIRS.forEach(([dr, dc], d) => {
            const list = [];
            let r = r0 + dr;
            let c = c0 + dc;
            while (r >= 0 && r < n && c >= 0 && c < n) {
                list.push(r * n + c);
                r += dr;
                c += dc;
            }
            rays[sq * 8 + d] = Int16Array.from(list);
        });
    }
    // 評価は、まわりに1マスの縁を足した盤で数える（縁は通れないので、盤の外かどうかを調べなくてよい）
    const wide = n + 2;
    const size = wide * wide;
    g = {
        n, cells, rays,
        wide,
        pad: Int16Array.from({ length: cells }, (_, sq) => (Math.floor(sq / n) + 1) * wide + (sq % n) + 1),
        steps: Int16Array.from(DIRS, ([dr, dc]) => dr * wide + dc),
        open: new Int8Array(size).fill(BLOCKED),     // 空きマスは 99、それ以外と縁は BLOCKED
        empties: new Int16Array(cells),
        queue: new Int16Array(cells),
        dq: [new Int8Array(size), new Int8Array(size)],
        dk: [new Int8Array(size), new Int8Array(size)],
        queens: [new Int16Array(4), new Int16Array(4)]
    };
    geoms.set(n, g);
    return g;
}

export const toBoard = (array) => Int8Array.from(array);

const POW = Array.from({ length: 100 }, (_, d) => (d >= 99 ? 0 : 2 ** -d));
const W_Q = 1.0;        // 女王の動きで先に着けるマスの数
const W_K = 0.7;        // 王の動きで先に着けるマスの数
const W_P = 1.6;        // 近さの点
const W_M = 0.12;       // 動き先の数
const TEMPO = 0.3;      // 同じ手数のとき、手番の側が先に着く分
const BLOCKED = -1;     // 手数の表で、通れないマス（どの手数よりも小さい）

// 女王の動きでの最短手数（queens を出発点に、空きマスだけを通る）
function queenDist(g, from, count, dist) {
    const { queue, steps } = g;
    dist.set(g.open);
    let head = 0;
    let tail = 0;
    for (let i = 0; i < count; i++) { dist[from[i]] = 0; queue[tail++] = from[i]; }
    while (head < tail) {
        const sq = queue[head++];
        const next = dist[sq] + 1;
        for (let d = 0; d < 8; d++) {
            const step = steps[d];
            // もっと少ない手数で着けるマスの先は、そのマスから1手で着けるので、調べなくてよい（通れないマスもここで止まる）
            for (let t = sq + step; dist[t] >= next; t += step) {
                if (dist[t] > next) { dist[t] = next; queue[tail++] = t; }
            }
        }
    }
}

// 王の動きでの最短手数
function kingDist(g, from, count, dist) {
    const { queue, steps } = g;
    dist.set(g.open);
    let head = 0;
    let tail = 0;
    for (let i = 0; i < count; i++) { dist[from[i]] = 0; queue[tail++] = from[i]; }
    while (head < tail) {
        const sq = queue[head++];
        const next = dist[sq] + 1;
        for (let d = 0; d < 8; d++) {
            const t = sq + steps[d];
            if (dist[t] > next) { dist[t] = next; queue[tail++] = t; }
        }
    }
}

// color から見た評価。mover は、この盤で次に打つ側
export function evaluate(g, board, color, mover) {
    const { cells, pad, steps, open, empties } = g;
    const me = color - 1;
    const op = 2 - color;
    const q = g.queens;
    let ne = 0;
    for (let sq = 0; sq < cells; sq++) {
        const p = pad[sq];
        if (board[sq] === 0) { open[p] = 99; empties[ne++] = p; } else open[p] = BLOCKED;
    }
    let nm = 0;
    let no = 0;
    let mobMe = 0;
    let mobOp = 0;
    for (let sq = 0; sq < cells; sq++) {
        const v = board[sq];
        if (v === 0 || v === 3) continue;
        const from = pad[sq];
        let mob = 0;
        for (let d = 0; d < 8; d++) {
            const step = steps[d];
            for (let t = from + step; open[t] !== BLOCKED; t += step) mob++;
        }
        if (v === color) { q[me][nm++] = from; mobMe += mob; } else { q[op][no++] = from; mobOp += mob; }
    }
    // 次に打つ側に動かせる女王がなければ、負け
    if (mover === color ? mobMe === 0 : mobOp === 0) return mover === color ? -WIN : WIN;
    const { dq, dk } = g;
    queenDist(g, q[me], nm, dq[0]);
    queenDist(g, q[op], no, dq[1]);
    kingDist(g, q[me], nm, dk[0]);
    kingDist(g, q[op], no, dk[1]);
    const tempo = mover === color ? TEMPO : -TEMPO;
    let tq = 0;
    let tk = 0;
    let tp = 0;
    const a = dq[0];
    const b = dq[1];
    const c = dk[0];
    const e = dk[1];
    for (let i = 0; i < ne; i++) {
        const sq = empties[i];
        const am = a[sq];
        const bm = b[sq];
        if (am < bm) tq += 1; else if (bm < am) tq -= 1; else if (am < 99) tq += tempo;
        const cm = c[sq];
        const em = e[sq];
        if (cm < em) tk += 1; else if (em < cm) tk -= 1; else if (cm < 99) tk += tempo;
        tp += POW[am] - POW[bm];
    }
    return W_Q * tq + W_K * tk + W_P * tp + W_M * (mobMe - mobOp);
}

export const encodeMove = (from, to, arrow, cells = 100) => (from * cells + to) * cells + arrow;
export const decodeMove = (code, cells = 100) => ({ from: Math.floor(code / (cells * cells)), to: Math.floor(code / cells) % cells, arrow: code % cells });

// 女王の動き先（評価の高い順）。矢はまだ撃たない
function queenMoves(g, board, color, ctx) {
    const { cells, rays } = g;
    const stage1 = [];
    for (let from = 0; from < cells; from++) {
        if (board[from] !== color) continue;
        board[from] = 0;
        for (let d = 0; d < 8; d++) {
            const ray = rays[from * 8 + d];
            for (let i = 0; i < ray.length && board[ray[i]] === 0; i++) {
                const to = ray[i];
                board[to] = color;
                ctx.evals++;
                stage1.push({ from, to, score: evaluate(g, board, color, 3 - color) });
                board[to] = 0;
            }
        }
        board[from] = color;
    }
    stage1.sort((x, y) => y.score - x.score || (x.from * cells + x.to) - (y.from * cells + y.to));
    return stage1;
}

// 候補の手（評価の高い順）。女王の動き先を評価して上位 queenLimit だけに、矢の先をすべて試す
// 返す配列の要素：{ from, to, arrow, score }（score は color から見た、打ったあとの評価）
function candidates(g, board, color, queenLimit, ctx) {
    const { cells, rays } = g;
    const stage1 = queenMoves(g, board, color, ctx);
    const moves = [];
    const top = Math.min(queenLimit, stage1.length);
    for (let k = 0; k < top; k++) {
        const { from, to } = stage1[k];
        board[from] = 0;
        board[to] = color;
        for (let d = 0; d < 8; d++) {
            const ray = rays[to * 8 + d];
            for (let i = 0; i < ray.length && board[ray[i]] === 0; i++) {
                const arrow = ray[i];
                board[arrow] = 3;
                ctx.evals++;
                moves.push({ from, to, arrow, score: evaluate(g, board, color, 3 - color) });
                board[arrow] = 0;
            }
        }
        board[to] = 0;
        board[from] = color;
    }
    moves.sort((x, y) => y.score - x.score || encodeMove(x.from, x.to, x.arrow, cells) - encodeMove(y.from, y.to, y.arrow, cells));
    return moves;
}

// いちばん下の読み：候補の中の最高の評価。beta 以上が出たら、残りは評価しない（親の手の選び方は変わらない）
// 評価した回数は、打ち切りの位置が変わらないように、飛ばした分も数える
function bestScore(g, board, color, queenLimit, beta, ctx) {
    const { rays } = g;
    const stage1 = queenMoves(g, board, color, ctx);
    if (!stage1.length) return null;
    let best = -Infinity;
    const top = Math.min(queenLimit, stage1.length);
    for (let k = 0; k < top; k++) {
        const { from, to } = stage1[k];
        board[from] = 0;
        board[to] = color;
        for (let d = 0; d < 8; d++) {
            const ray = rays[to * 8 + d];
            for (let i = 0; i < ray.length && board[ray[i]] === 0; i++) {
                ctx.evals++;
                if (best >= beta) continue;
                const arrow = ray[i];
                board[arrow] = 3;
                const score = evaluate(g, board, color, 3 - color);
                board[arrow] = 0;
                if (score > best) best = score;
            }
        }
        board[to] = 0;
        board[from] = color;
    }
    return best;
}

// 深さ depth の読み（color から見た評価）。widths[depth] は、その深さで深く読む手の数、queens[depth] は動き先の候補数
function search(g, board, color, depth, alpha, beta, ctx) {
    if (ctx.evals >= ctx.budget) return evaluate(g, board, color, color);
    if (depth <= 1) return bestScore(g, board, color, ctx.queens[depth] ?? 4, beta, ctx) ?? -WIN + (ctx.depth - depth);
    const moves = candidates(g, board, color, ctx.queens[depth] ?? 4, ctx);
    if (!moves.length) return -WIN + (ctx.depth - depth);
    if (moves[0].score >= WIN / 2) return moves[0].score;
    const limit = Math.min(moves.length, ctx.widths[depth] ?? 3);
    let best = -Infinity;
    for (let i = 0; i < limit; i++) {
        const { from, to, arrow } = moves[i];
        board[from] = 0;
        board[to] = color;
        board[arrow] = 3;
        const value = -search(g, board, 3 - color, depth - 1, -beta, -alpha, ctx);
        board[arrow] = 0;
        board[to] = 0;
        board[from] = color;
        if (value > best) best = value;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
    }
    return best;
}

/**
 * 局面の手を評価する。opt：{ depth, rootQueens, rootLimit, widths, queens, budget }
 *   depth 1 は、候補の評価をそのまま返す（1手読み）。2 以上は、上位 rootLimit 手を、相手の返しまで読む
 * 返す scored：[{ from, to, arrow, score, code }]（評価の高い順。読んだ手は読んだあとの評価、読まなかった手は静的な評価）
 *   読んだ手のうち、いちばんよい手に届かないものの評価は、正確な値ではなく上限
 */
export function analyze(boardArray, n, color, opt) {
    const g = geom(n);
    const board = toBoard(boardArray);
    const ctx = { evals: 0, budget: opt.budget ?? 20000, widths: opt.widths ?? {}, queens: opt.queens ?? {}, depth: opt.depth };
    const moves = candidates(g, board, color, opt.rootQueens ?? 10, ctx);
    const cells = g.cells;
    if (opt.depth > 1) {
        const limit = Math.min(moves.length, opt.rootLimit ?? 8);
        let alpha = -Infinity;
        for (let i = 0; i < limit; i++) {
            const m = moves[i];
            if (m.score >= WIN / 2) { alpha = Math.max(alpha, m.score); continue; }
            board[m.from] = 0;
            board[m.to] = color;
            board[m.arrow] = 3;
            // 同じ評価の手を見分けるため、窓は狭めすぎない（alpha の少し下から）
            m.score = -search(g, board, 3 - color, opt.depth - 1, -Infinity, -(alpha - 1e-6), ctx);
            board[m.arrow] = 0;
            board[m.to] = 0;
            board[m.from] = color;
            if (m.score > alpha) alpha = m.score;
        }
        moves.length = limit;
    }
    moves.forEach(m => { m.code = encodeMove(m.from, m.to, m.arrow, cells); });
    moves.sort((x, y) => y.score - x.score || x.code - y.code);
    return { scored: moves, evals: ctx.evals };
}
