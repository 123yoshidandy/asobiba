/**
 * CPU の読みの部品（DOM に依存しない）
 * 速さのため、盤を Int8Array(42) と列ごとの高さで持ち、落とす・戻すを1手ずつ行う
 * 0 空き／1 赤／2 黄。マスの番号は rules.js と同じ（r*7+c、r は上から）
 *
 * - アルファベータ法（ネガマックス）。試す列は真ん中から（枝刈りが効く）
 * - 4つ並べる手は、早いほど高い点（WIN + 残りの深さ）にする。読み切れる終盤は、最後まで読んで勝ち・引き分け・負けを出す
 * - 読みきれない先の局面の点：4マスの窓（横・縦・斜めの69本）に、自分だけ・相手だけのコマが何個あるかで数える。真ん中の列は加点
 * - 読む深さと局面の数（node の上限）で打ち切り、時間は使わない（端末の速さで手が変わらないように）
 */

export const COLS = 7;
export const ROWS = 6;
export const WIN = 100000;
const CELLS = COLS * ROWS;
const ORDER = [3, 2, 4, 1, 5, 0, 6];

// 4マスの窓（横・縦・斜め）
const WINDOWS = (() => {
    const list = [];
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
                const er = r + dr * 3;
                const ec = c + dc * 3;
                if (er < 0 || er >= ROWS || ec < 0 || ec >= COLS) continue;
                for (let k = 0; k < 4; k++) list.push((r + dr * k) * COLS + c + dc * k);
            }
        }
    }
    return Int8Array.from(list);
})();
const WINDOW_COUNT = WINDOWS.length / 4;
// 真ん中ほど多くの線に通る
const CENTER = Int8Array.from({ length: CELLS }, (_, sq) => [0, 1, 2, 4, 2, 1, 0][sq % COLS]);
// 窓のコマの数ごとの点（自分だけが n 個）
const WINDOW_SCORE = [0, 1, 5, 25];

export function toBoard(board42) {
    return Int8Array.from(board42);
}

// idx に me のコマを置いたら4つ並ぶか（置いたあとの盤で調べる）
export function winsAt(b, idx, me) {
    const r = Math.floor(idx / COLS);
    const c = idx % COLS;
    for (let d = 0; d < 4; d++) {
        const dr = d === 0 ? 0 : 1;
        const dc = d === 1 ? 0 : d === 2 ? 1 : d === 3 ? -1 : 1;
        let n = 1;
        for (let k = 1; k < 4; k++) {
            const rr = r + dr * k;
            const cc = c + dc * k;
            if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || b[rr * COLS + cc] !== me) break;
            n++;
        }
        for (let k = 1; k < 4; k++) {
            const rr = r - dr * k;
            const cc = c - dc * k;
            if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || b[rr * COLS + cc] !== me) break;
            n++;
        }
        if (n >= 4) return true;
    }
    return false;
}

// 手番 me から見た局面の点（読みの先の見立て）
export function evaluate(b, me, opp) {
    let score = 0;
    for (let sq = 0; sq < CELLS; sq++) {
        if (b[sq] === me) score += CENTER[sq];
        else if (b[sq] === opp) score -= CENTER[sq];
    }
    for (let w = 0; w < WINDOW_COUNT; w++) {
        let mine = 0;
        let theirs = 0;
        for (let k = 0; k < 4; k++) {
            const s = b[WINDOWS[w * 4 + k]];
            if (s === me) mine++;
            else if (s === opp) theirs++;
        }
        if (mine && theirs) continue;
        if (mine) score += WINDOW_SCORE[mine];
        else if (theirs) score -= WINDOW_SCORE[theirs];
    }
    return score;
}

const ABORT = Symbol('abort');

class Searcher {
    constructor(board42, limit) {
        this.b = toBoard(board42);
        this.h = new Int8Array(COLS);
        for (let c = 0; c < COLS; c++) {
            let h = 0;
            while (h < ROWS && this.b[(ROWS - 1 - h) * COLS + c] !== 0) h++;
            this.h[c] = h;
        }
        this.nodes = 0;
        this.limit = limit;
    }

    tick() {
        if (++this.nodes > this.limit) throw ABORT;
    }

    // 手番 me（相手 opp）の点。left は盤の空きの数
    search(me, opp, depth, alpha, beta, left) {
        this.tick();
        if (left === 0) return 0;
        if (depth === 0) return evaluate(this.b, me, opp);
        const { b, h } = this;
        let best = -Infinity;
        for (let k = 0; k < COLS; k++) {
            const col = ORDER[k];
            if (h[col] >= ROWS) continue;
            const idx = (ROWS - 1 - h[col]) * COLS + col;
            b[idx] = me;
            h[col]++;
            const v = winsAt(b, idx, me) ? WIN + depth : -this.search(opp, me, depth - 1, -beta, -alpha, left - 1);
            h[col]--;
            b[idx] = 0;
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }

    // 根の1手（col を落として、そのあとを depth 手読む）の点
    rootScore(col, me, opp, depth, alpha, beta, left) {
        const { b, h } = this;
        const idx = (ROWS - 1 - h[col]) * COLS + col;
        b[idx] = me;
        h[col]++;
        let v;
        try {
            v = winsAt(b, idx, me) ? WIN + depth : -this.search(opp, me, depth - 1, -beta, -alpha, left - 1);
        } finally {
            h[col]--;
            b[idx] = 0;
        }
        return v;
    }
}

/**
 * 根の手それぞれの点
 * board42：盤、color：手番の色、opt：{ depth（必ず読む深さ）, maxDepth, nodeLimit, exact（読み切る空きの数）, exactLimit, margin }
 * 戻り値：{ scored: [{ col, score }], depth, exact（読み切ったか）, nodes }
 *   読み切ったとき、score は WIN（勝ち）・0（引き分け）・-WIN（負け）に、早さの差が付く。中盤では局面の点
 *   margin を渡すと、一番良い手より margin 以上悪い手は上限だけの点になる（既定 1。すべて正確に出すなら Infinity）
 */
export function analyze(board42, color, opt) {
    const me = color;
    const opp = 3 - color;
    const probe = new Searcher(board42, Infinity);
    const roots = ORDER.filter(col => probe.h[col] < ROWS);
    if (!roots.length) return { scored: [], depth: 0, exact: false, nodes: 0 };
    const left = board42.filter(s => s === 0).length;
    let nodes = 0;

    // 終盤：最後まで読み切る
    if (left <= (opt.exact ?? 0)) {
        const s = new Searcher(board42, opt.exactLimit ?? Infinity);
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
    const s = new Searcher(board42, Infinity);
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
            // 途中の読みは捨てる（盤は rootScore が戻している）
            break;
        }
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored, depth: reached, exact: false, nodes: s.nodes };
}

// 確かめ用：枝刈りなしで最後まで読んだ結果（勝ち 1・引き分け 0・負け -1。テストで読み切りの正しさを比べる）
export function bruteForce(board42, color) {
    const s = new Searcher(board42, Infinity);
    const { b, h } = s;
    const walk = (me, opp, left) => {
        if (left === 0) return 0;
        let best = -Infinity;
        for (let col = 0; col < COLS; col++) {
            if (h[col] >= ROWS) continue;
            const idx = (ROWS - 1 - h[col]) * COLS + col;
            b[idx] = me;
            h[col]++;
            const v = winsAt(b, idx, me) ? 1 : -walk(opp, me, left - 1);
            h[col]--;
            b[idx] = 0;
            if (v > best) best = v;
        }
        return best;
    };
    return walk(color, 3 - color, board42.filter(x => x === 0).length);
}
