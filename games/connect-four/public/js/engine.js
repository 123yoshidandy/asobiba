/**
 * CPU の読みの部品（DOM に依存しない）
 * 速さのため、盤を Int8Array（7×6 なら 42）と列ごとの高さで持ち、落とす・戻すを1手ずつ行う
 * 0 空き／1 赤／2 黄。マスの番号は rules.js と同じ（r*列数+c、r は上から）。盤の大きさ（5×4・7×6・8×7）は、盤の長さから決める
 * ミゼール（opt.misere）：4つ並べた方が負け。4つ並べる手を、負けの点（早いほど低い）にする。読みの先の見立ては、向きを逆にする
 *
 * - アルファベータ法（ネガマックス）。試す列は真ん中から（枝刈りが効く）
 * - 4つ並べる手は、早いほど高い点（WIN + 残りの深さ）にする。読み切れる終盤は、最後まで読んで勝ち・引き分け・負けを出す
 * - 読みきれない先の局面の点：4マスの窓（横・縦・斜めの69本）に、自分だけ・相手だけのコマが何個あるかで数える。真ん中の列は加点
 * - 読む深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 */

export const COLS = 7;
export const ROWS = 6;
export const WIN = 100000;
// 盤の長さ → 列数・段数（rules.js の BOARD_SIZES と同じ）
const DIMS = new Map([[20, [5, 4]], [42, [7, 6]], [56, [8, 7]]]);

// 盤の大きさごとの形（4マスの窓・真ん中の加点・試す列の順）。一度作ったら使い回す
const GEOS = new Map();
function geoOf(length) {
    let geo = GEOS.get(length);
    if (geo) return geo;
    const [cols, rows] = DIMS.get(length) ?? [COLS, ROWS];
    const cells = cols * rows;
    // 4マスの窓（横・縦・斜め）
    const list = [];
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const er = r + dr * 3;
                const ec = c + dc * 3;
                if (er < 0 || er >= rows || ec < 0 || ec >= cols) continue;
                for (let k = 0; k < 4; k++) list.push((r + dr * k) * cols + c + dc * k);
            }
        }
    }
    // 真ん中ほど多くの線に通る（真ん中の列からの距離ごとの加点。7列なら 0・1・2・4・2・1・0）
    const centerOf = (c) => [4, 2, 1, 0][Math.min(3, Math.ceil(Math.abs(c - (cols - 1) / 2)))];
    // 試す列：真ん中から（同じ距離なら左から）
    const order = Array.from({ length: cols }, (_, c) => c).sort((a, b) => Math.abs(a - (cols - 1) / 2) - Math.abs(b - (cols - 1) / 2) || a - b);
    // マスごとの、そのマスを通る窓の番号（読みで点を差分で出すのに使う）
    const through = Array.from({ length: cells }, () => []);
    list.forEach((sq, i) => through[sq].push(i >> 2));
    const cellStart = new Int16Array(cells + 1);
    through.forEach((ids, sq) => { cellStart[sq + 1] = cellStart[sq] + ids.length; });
    geo = {
        cols, rows, cells, order, cellStart,
        cellWindows: Int16Array.from(through.flat()),
        windows: Int8Array.from(list),
        windowCount: list.length / 4,
        center: Int8Array.from({ length: cells }, (_, sq) => centerOf(sq % cols))
    };
    GEOS.set(length, geo);
    return geo;
}

// 窓のコマの数ごとの点（自分だけが n 個）
const WINDOW_SCORE = [0, 1, 5, 25];

// 窓の中身を「赤の数＋黄の数×5」の番号にしたときの、赤から見た点（両方ある窓は 0）。4つそろう手は読みの中で先に勝ちにするので使わない
const CODE_SCORE = Int16Array.from({ length: 25 }, (_, code) => {
    const red = code % 5;
    const yellow = (code - red) / 5;
    if (red && yellow) return 0;
    return red ? WINDOW_SCORE[red] ?? 0 : -(WINDOW_SCORE[yellow] ?? 0);
});

export function toBoard(board) {
    return Int8Array.from(board);
}

// idx に me のコマを置いたら4つ並ぶか（置いたあとの盤で調べる）。cols・rows は盤の大きさ（既定は 7×6）
export function winsAt(b, idx, me, cols = COLS, rows = ROWS) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    for (let d = 0; d < 4; d++) {
        const dr = d === 0 ? 0 : 1;
        const dc = d === 1 ? 0 : d === 2 ? 1 : d === 3 ? -1 : 1;
        let n = 1;
        for (let k = 1; k < 4; k++) {
            const rr = r + dr * k;
            const cc = c + dc * k;
            if (rr < 0 || rr >= rows || cc < 0 || cc >= cols || b[rr * cols + cc] !== me) break;
            n++;
        }
        for (let k = 1; k < 4; k++) {
            const rr = r - dr * k;
            const cc = c - dc * k;
            if (rr < 0 || rr >= rows || cc < 0 || cc >= cols || b[rr * cols + cc] !== me) break;
            n++;
        }
        if (n >= 4) return true;
    }
    return false;
}

// 手番 me から見た局面の点（読みの先の見立て）。ミゼールは向きを逆にする（自分の3つ並びは、自分が4つ目を置かされる重荷になる）
export function evaluate(b, me, opp, misere = false) {
    const { cells, center, windows, windowCount } = geoOf(b.length);
    let score = 0;
    for (let sq = 0; sq < cells; sq++) {
        if (b[sq] === me) score += center[sq];
        else if (b[sq] === opp) score -= center[sq];
    }
    for (let w = 0; w < windowCount; w++) {
        let mine = 0;
        let theirs = 0;
        for (let k = 0; k < 4; k++) {
            const s = b[windows[w * 4 + k]];
            if (s === me) mine++;
            else if (s === opp) theirs++;
        }
        if (mine && theirs) continue;
        if (mine) score += WINDOW_SCORE[mine];
        else if (theirs) score -= WINDOW_SCORE[theirs];
    }
    return misere ? -score : score;
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(board, limit, misere = false) {
        this.b = toBoard(board);
        this.geo = geoOf(board.length);
        this.misere = misere;
        const { cols, rows } = this.geo;
        this.h = new Int8Array(cols);
        for (let c = 0; c < cols; c++) {
            let h = 0;
            while (h < rows && this.b[(rows - 1 - h) * cols + c] !== 0) h++;
            this.h[c] = h;
        }
        this.nodes = 0;
        this.limit = limit;
        // 窓ごとの中身の番号と、赤から見た局面の点。コマを置く・戻すたびに、通る窓だけを直す（evaluate と同じ値になる）
        this.codes = new Uint8Array(this.geo.windowCount);
        this.score = 0;
        for (let sq = 0; sq < this.geo.cells; sq++) if (this.b[sq]) this.place(sq, this.b[sq]);
    }

    // sq に color のコマを置いた分だけ、窓と点を直す。4つそろったら true
    place(sq, color) {
        const { cellStart, cellWindows, center } = this.geo;
        const { codes } = this;
        const step = color === 1 ? 1 : 5;
        const four = step * 4;
        let delta = color === 1 ? center[sq] : -center[sq];
        let won = false;
        for (let k = cellStart[sq], end = cellStart[sq + 1]; k < end; k++) {
            const w = cellWindows[k];
            const code = codes[w];
            const next = code + step;
            codes[w] = next;
            delta += CODE_SCORE[next] - CODE_SCORE[code];
            if (next === four) won = true;
        }
        this.score += delta;
        return won;
    }

    remove(sq, color) {
        const { cellStart, cellWindows, center } = this.geo;
        const { codes } = this;
        const step = color === 1 ? 1 : 5;
        let delta = color === 1 ? -center[sq] : center[sq];
        for (let k = cellStart[sq], end = cellStart[sq + 1]; k < end; k++) {
            const w = cellWindows[k];
            const code = codes[w];
            const next = code - step;
            codes[w] = next;
            delta += CODE_SCORE[next] - CODE_SCORE[code];
        }
        this.score += delta;
    }

    // いまの局面の、me から見た点（evaluate と同じ）
    standing(me) {
        const score = me === 1 ? this.score : -this.score;
        return this.misere ? -score : score;
    }

    // 読みの葉の1手：盤を書き換えずに、sq に me を置いた点（me から見た値）を出す。4つそろうなら null
    peek(sq, me) {
        const { cellStart, cellWindows, center } = this.geo;
        const { codes } = this;
        const step = me === 1 ? 1 : 5;
        const four = step * 4;
        let delta = me === 1 ? center[sq] : -center[sq];
        for (let k = cellStart[sq], end = cellStart[sq + 1]; k < end; k++) {
            const code = codes[cellWindows[k]];
            const next = code + step;
            if (next === four) return null;
            delta += CODE_SCORE[next] - CODE_SCORE[code];
        }
        const score = me === 1 ? this.score + delta : -(this.score + delta);
        return this.misere ? -score : score;
    }

    // 4つ並べる手の点：ふつうは勝ち（早いほど高い）、ミゼールは負け（早いほど低い）
    lineScore(depth) {
        return this.misere ? -(WIN + depth) : WIN + depth;
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // 手番 me（相手 opp）の点。left は盤の空きの数。コマは b に書かず、列の高さと窓の中身だけを進める
    search(me, opp, depth, alpha, beta, left) {
        this.tick();
        if (left === 0) return 0;
        if (depth === 0) return this.standing(me);
        const { h } = this;
        const { cols, rows, order } = this.geo;
        let best = -Infinity;
        for (let k = 0; k < cols; k++) {
            const col = order[k];
            if (h[col] >= rows) continue;
            const idx = (rows - 1 - h[col]) * cols + col;
            let v;
            if (depth === 1) {
                // 葉は、呼び出さずにここで数える（局面の数え方は同じ）
                v = this.peek(idx, me);
                if (v === null) v = this.lineScore(depth);
                else {
                    this.tick();
                    if (left === 1) v = 0;
                }
            } else {
                h[col]++;
                v = this.place(idx, me) ? this.lineScore(depth) : -this.search(opp, me, depth - 1, -beta, -alpha, left - 1);
                this.remove(idx, me);
                h[col]--;
            }
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }

    // 根の1手（col を落として、そのあとを depth 手読む）の点。打ち切り（ABORT）のあとは、この読みを使い回さない
    rootScore(col, me, opp, depth, alpha, beta, left) {
        const { h } = this;
        const { cols, rows } = this.geo;
        const idx = (rows - 1 - h[col]) * cols + col;
        h[col]++;
        const v = this.place(idx, me) ? this.lineScore(depth) : -this.search(opp, me, depth - 1, -beta, -alpha, left - 1);
        this.remove(idx, me);
        h[col]--;
        return v;
    }
}

/**
 * 根の手それぞれの点
 * board：盤（長さから大きさを決める）、color：手番の色、opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit, exact（読み切る空きの数）, exactLimit, margin, misere（4つ並べた方が負け） }
 * 戻り値：{ scored: [{ col, score }], depth, exact（読み切ったか）, nodes }
 *   読み切ったとき、score は WIN（勝ち）・0（引き分け）・-WIN（負け）に、早さの差が付く。中盤では局面の点
 *   margin を渡すと、一番良い手より margin 以上悪い手は上限だけの点になる（既定 1。すべて正確に出すなら Infinity）
 */
export function analyze(board42, color, opt) {
    const me = color;
    const opp = 3 - color;
    const misere = Boolean(opt.misere);
    const probe = new Searcher(board42, Infinity, misere);
    const { rows } = probe.geo;
    const roots = probe.geo.order.filter(col => probe.h[col] < rows);
    if (!roots.length) return { scored: [], depth: 0, exact: false, nodes: 0 };
    const left = board42.filter(s => s === 0).length;
    let nodes = 0;

    // 終盤：最後まで読み切る
    if (left <= (opt.exact ?? 0)) {
        const s = new Searcher(board42, opt.exactLimit ?? Infinity, misere);
        try {
            let alpha = -Infinity;
            const scored = roots.map(col => {
                const v = s.rootScore(col, me, opp, left, alpha - 1, Infinity, left);
                if (v > alpha) alpha = v;
                return { col, score: v };
            });
            return { scored, depth: left, exact: true, nodes: s.nodes };
        } catch (error) {
            if (error !== ABORT) throw error;
            nodes += s.nodes;
        }
    }

    // 中盤：決めた深さまでは必ず読み、そのあとは上限まで1手ずつ深くする
    let scored = roots.map(col => ({ col, score: 0 }));
    let reached = 0;
    const s = new Searcher(board42, Infinity, misere);
    s.nodes = nodes;
    for (let d = 1; d <= (opt.maxDepth ?? opt.depth); d++) {
        s.limit = d > opt.depth ? (opt.nodeLimit ?? Infinity) : Infinity;
        const order = [...scored].sort((x, y) => y.score - x.score);
        let alpha = -Infinity;
        try {
            scored = order.map(({ col }) => {
                const v = s.rootScore(col, me, opp, d, alpha - (opt.margin ?? 1), Infinity, left);
                if (v > alpha) alpha = v;
                return { col, score: v };
            });
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            // 途中の読みは捨てる（この読みの盤の状態は、このあと使わない）
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored, depth: reached, exact: false, nodes: s.nodes };
}

// ---- 四方から ----

// 差し込んで止まれる空きマス。端から見て、最初のコマの手前（コマがなければ向こうの端）
export function reachable(b, cols, rows) {
    const found = new Uint8Array(cols * rows);
    const scan = (start, step, length) => {
        let stop = -1;
        for (let i = 0, sq = start; i < length && b[sq] === 0; i++, sq += step) stop = sq;
        if (stop >= 0) found[stop] = 1;
    };
    for (let c = 0; c < cols; c++) {
        scan(c, cols, rows);
        scan((rows - 1) * cols + c, -cols, rows);
    }
    for (let r = 0; r < rows; r++) {
        scan(r * cols, 1, cols);
        scan(r * cols + cols - 1, -1, cols);
    }
    const list = [];
    for (let sq = 0; sq < found.length; sq++) if (found[sq]) list.push(sq);
    return list;
}

/**
 * 四方からの盤の、止まれるマスごとの点
 * opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit }。戻り値：{ scored: [{ sq, score }], depth, nodes }
 */
export function analyzeSides(board, color, { depth = 2, maxDepth = depth, nodeLimit = Infinity } = {}) {
    const geo = geoOf(board.length);
    const { cols, rows, center } = geo;
    const b = Int8Array.from(board);
    let nodes = 0;
    let limit = Infinity;
    // 真ん中に近いマスから読む（枝刈りが効く）
    const cellsOf = () => reachable(b, cols, rows).sort((x, y) => center[y] - center[x]);
    const value = (sq, me, d, alpha, beta) => {
        b[sq] = me;
        const v = winsAt(b, sq, me, cols, rows) ? WIN + d : -search(3 - me, d - 1, -beta, -alpha);
        b[sq] = 0;
        return v;
    };
    const search = (me, d, alpha, beta) => {
        if (++nodes > limit) throw ABORT;
        const list = cellsOf();
        if (!list.length) return 0;
        if (d === 0) return evaluate(b, me, 3 - me);
        let best = -Infinity;
        for (const sq of list) {
            const v = value(sq, me, d, alpha, beta);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    };
    let scored = cellsOf().map(sq => ({ sq, score: 0 }));
    let reached = 0;
    for (let d = 1; d <= maxDepth && scored.length; d++) {
        limit = d > depth ? nodeLimit : Infinity;
        let alpha = -Infinity;
        try {
            scored = [...scored].sort((x, y) => y.score - x.score).map(({ sq }) => {
                const score = value(sq, color, d, alpha - 1, Infinity);
                if (score > alpha) alpha = score;
                return { sq, score };
            });
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            b.set(board);
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored, depth: reached, nodes };
}

// ---- 下から抜ける ----

// color の4つ並びがあるか（4マスの窓で調べる）
function hasLine(b, color, { windows }) {
    for (let w = 0; w < windows.length; w += 4) {
        if (b[windows[w]] === color && b[windows[w + 1]] === color && b[windows[w + 2]] === color && b[windows[w + 3]] === color) return true;
    }
    return false;
}

// me の指せる手と、指したあとの盤。won：1 は me の勝ち、-1 は相手の勝ち（抜いて両方そろったら me の勝ち）
function popChildren(b, me, geo) {
    const { cols, rows, order } = geo;
    const list = [];
    for (const col of order) {
        let row = rows - 1;
        while (row >= 0 && b[row * cols + col] !== 0) row--;
        if (row < 0) continue;
        const next = b.slice();
        next[row * cols + col] = me;
        list.push({ col, pop: false, next, won: hasLine(next, me, geo) ? 1 : 0 });
    }
    for (const col of order) {
        if (b[(rows - 1) * cols + col] !== me) continue;
        const next = b.slice();
        for (let row = rows - 1; row > 0; row--) next[row * cols + col] = next[(row - 1) * cols + col];
        next[col] = 0;
        list.push({ col, pop: true, next, won: hasLine(next, me, geo) ? 1 : hasLine(next, 3 - me, geo) ? -1 : 0 });
    }
    return list;
}

/**
 * 下から抜ける盤の、根の手それぞれの点
 * opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit, seen（局面ごとの出た回数）, sides（色ごとの側の番号。seen の鍵に使う） }
 * 戻り値：{ scored: [{ col, pop, score }], depth, nodes }
 */
export function analyzePop(board, color, { depth = 4, maxDepth = depth, nodeLimit = Infinity, seen = {}, sides = { 1: 0, 2: 1 } } = {}) {
    const geo = geoOf(board.length);
    let nodes = 0;
    let limit = Infinity;
    const search = (b, me, d, alpha, beta) => {
        if (++nodes > limit) throw ABORT;
        if (d === 0) return evaluate(b, me, 3 - me);
        let best = -Infinity;
        for (const child of popChildren(b, me, geo)) {
            const v = child.won ? child.won * (WIN + d) : -search(child.next, 3 - me, d - 1, -beta, -alpha);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best === -Infinity ? 0 : best;
    };
    const roots = popChildren(Int8Array.from(board), color, geo);
    // 次の局面が3回目になる手は、引き分け
    const draws = (child) => (seen[`${child.next.join('')}:${sides[3 - color]}`] ?? 0) >= 2;
    let scored = roots.map(child => ({ child, score: 0 }));
    let reached = 0;
    for (let d = 1; d <= maxDepth; d++) {
        limit = d > depth ? nodeLimit : Infinity;
        let alpha = -Infinity;
        try {
            scored = [...scored].sort((x, y) => y.score - x.score).map(({ child }) => {
                const score = child.won ? child.won * (WIN + d) : draws(child) ? 0 : -search(child.next, 3 - color, d - 1, -Infinity, -(alpha - 1));
                if (score > alpha) alpha = score;
                return { child, score };
            });
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored: scored.map(({ child, score }) => ({ col: child.col, pop: child.pop, score })), depth: reached, nodes };
}

// 確かめ用：枝刈りなしで最後まで読んだ結果（勝ち 1・引き分け 0・負け -1。テストで読み切りの正しさを比べる。ミゼールは4つ並べた方が負け）
export function bruteForce(board42, color, { misere = false } = {}) {
    const s = new Searcher(board42, Infinity, misere);
    const { b, h } = s;
    const { cols, rows } = s.geo;
    const walk = (me, opp, left) => {
        if (left === 0) return 0;
        let best = -Infinity;
        for (let col = 0; col < cols; col++) {
            if (h[col] >= rows) continue;
            const idx = (rows - 1 - h[col]) * cols + col;
            b[idx] = me;
            h[col]++;
            const v = winsAt(b, idx, me, cols, rows) ? (misere ? -1 : 1) : -walk(opp, me, left - 1);
            h[col]--;
            b[idx] = 0;
            if (v > best) best = v;
        }
        return best;
    };
    return walk(color, 3 - color, board42.filter(x => x === 0).length);
}
