/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は配列（0 空き／1 黒／2 白。マスの番号は rules.js と同じ）。陣営は 1 黒／2 白。ルールは rules.js と同じ（6個並べば勝ち）
 *
 * 考え方
 * - 盤の「6マスの窓」（縦・横・斜めに6マス並んだ範囲）ごとに、黒と白の石の数を持つ。石を置く・戻すのたびに、そのマスを通る窓（最大24本）だけを更新する
 * - 評価：窓に片方の石しかないとき、その石の数に応じた点を、その側に足す（黒から見た合計。手番の側から見る形に直して使う）
 * - 窓に自分の石が4個以上あり、相手の石がないなら、1回の手番（2個）で勝てる（勝ち）。相手にそういう窓があれば、その窓のどれかのマスに石を置いて全部ふさがないと負ける（必須の守り）
 * - 1回の手番は石2個。組み合わせは多いので、「石を置いたときの点の増え方」が大きい空きマス（既存の石の近くだけ）を上位から選び、
 *   1個目の候補ごとに、置いたあとの2個目の候補を選んで、組を作る。必須の守りがあるときは、全部ふさぐ組だけを候補にする
 * - 探索はネガマックス（アルファベータ法）。読む量は深さと節の数の上限で決まり、時間は使わない（端末の速さで手が変わらないように。テストで再現できるように）
 */

export const WIN = 1000000;
const LEN = 6;
const MAX_PLY = 40;
// 窓に片方の石が k 個あるときの点（相手の石がない窓だけ）
const POINTS = [0, 1, 6, 36, 240, 2400, 60000];
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

const geometryCache = new Map();

// 盤の一辺 n の、6マスの窓の一覧と、マスごとの窓の一覧
function geometry(n) {
    const cached = geometryCache.get(n);
    if (cached) return cached;
    const cells = [];
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            for (const [dr, dc] of DIRS) {
                const er = r + dr * (LEN - 1);
                const ec = c + dc * (LEN - 1);
                if (er < 0 || er >= n || ec < 0 || ec >= n) continue;
                for (let k = 0; k < LEN; k++) cells.push((r + dr * k) * n + (c + dc * k));
            }
        }
    }
    const count = cells.length / LEN;
    const lists = Array.from({ length: n * n }, () => []);
    for (let w = 0; w < count; w++) for (let k = 0; k < LEN; k++) lists[cells[w * LEN + k]].push(w);
    const result = { count, cells: Int16Array.from(cells), cellWins: lists.map(list => Int32Array.from(list)) };
    geometryCache.set(n, result);
    return result;
}

// 窓の黒 b 個・白 x 個の点（黒から見る）
const windowValue = (b, x) => (x === 0 ? POINTS[b] : b === 0 ? -POINTS[x] : 0);

function createSearcher(board, n) {
    const geo = geometry(n);
    const total = n * n;
    const cells = new Int8Array(total);
    const cnt = [null, new Int8Array(geo.count), new Int8Array(geo.count)];
    const near = new Int16Array(total);        // そのマスの2マス以内にある石の数
    const thr = [0, 0, 0];                     // 側ごとの「勝てる窓」の数（自分の石が4個以上・相手の石なし）
    let score = 0;                             // 黒から見た評価
    let empties = total;
    let nodes = 0;
    let limit = Infinity;
    let aborted = false;
    const center = ((n - 1) >> 1) * n + ((n - 1) >> 1);

    function place(sq, side) {
        cells[sq] = side;
        empties--;
        const mine = cnt[side];
        const list = geo.cellWins[sq];
        for (let i = 0; i < list.length; i++) {
            const w = list[i];
            const b = cnt[1][w];
            const x = cnt[2][w];
            score -= windowValue(b, x);
            if (b >= 4 && x === 0) thr[1]--;
            if (x >= 4 && b === 0) thr[2]--;
            mine[w]++;
            const nb = cnt[1][w];
            const nx = cnt[2][w];
            score += windowValue(nb, nx);
            if (nb >= 4 && nx === 0) thr[1]++;
            if (nx >= 4 && nb === 0) thr[2]++;
        }
        bumpNear(sq, 1);
    }

    function unplace(sq) {
        const side = cells[sq];
        cells[sq] = 0;
        empties++;
        const mine = cnt[side];
        const list = geo.cellWins[sq];
        for (let i = 0; i < list.length; i++) {
            const w = list[i];
            const b = cnt[1][w];
            const x = cnt[2][w];
            score -= windowValue(b, x);
            if (b >= 4 && x === 0) thr[1]--;
            if (x >= 4 && b === 0) thr[2]--;
            mine[w]--;
            const nb = cnt[1][w];
            const nx = cnt[2][w];
            score += windowValue(nb, nx);
            if (nb >= 4 && nx === 0) thr[1]++;
            if (nx >= 4 && nb === 0) thr[2]++;
        }
        bumpNear(sq, -1);
    }

    function bumpNear(sq, delta) {
        const r0 = (sq / n) | 0;
        const c0 = sq % n;
        for (let r = Math.max(0, r0 - 2); r <= Math.min(n - 1, r0 + 2); r++) {
            for (let c = Math.max(0, c0 - 2); c <= Math.min(n - 1, c0 + 2); c++) near[r * n + c] += delta;
        }
    }

    // 空きマス sq に side が石を置いたときの、点の増え方（攻め：自分の窓が伸びる分＋守り：相手の窓をつぶす分）
    function cellScore(sq, side) {
        const mine = cnt[side];
        const theirs = cnt[3 - side];
        const list = geo.cellWins[sq];
        let s = 0;
        for (let i = 0; i < list.length; i++) {
            const w = list[i];
            const m = mine[w];
            const o = theirs[w];
            if (o === 0) s += POINTS[m + 1] - POINTS[m];
            else if (m === 0) s += POINTS[o];
        }
        // 同じ点なら、盤の中央に近いほう
        const dr = ((sq / n) | 0) - ((center / n) | 0);
        const dc = (sq % n) - (center % n);
        return s - (Math.abs(dr) + Math.abs(dc)) * 0.01;
    }

    // 石の近くの空きマスのうち、点の増え方が大きい上位 k 個（点の大きい順）。石が1つもなければ中央
    function topSingles(side, k) {
        const topCells = [];
        const topScores = [];
        for (let sq = 0; sq < total; sq++) {
            if (cells[sq] !== 0 || near[sq] === 0) continue;
            const s = cellScore(sq, side);
            if (topCells.length === k && s <= topScores[k - 1]) continue;
            let i = topCells.length < k ? topCells.length : k - 1;
            while (i > 0 && topScores[i - 1] < s) {
                topCells[i] = topCells[i - 1];
                topScores[i] = topScores[i - 1];
                i--;
            }
            topCells[i] = sq;
            topScores[i] = s;
        }
        if (!topCells.length && cells[center] === 0) topCells.push(center);
        return topCells;
    }

    // 相手の「勝てる窓」を全部ふさぐ組（石2個）の候補。なければ空（その手番では守りきれない）
    function coverPairs(side, width) {
        const enemy = 3 - side;
        const threats = [];
        for (let w = 0; w < geo.count; w++) if (cnt[enemy][w] >= 4 && cnt[side][w] === 0) threats.push(w);
        if (threats.length > 30) return [];
        const masks = new Map();
        threats.forEach((w, i) => {
            for (let k = 0; k < LEN; k++) {
                const sq = geo.cells[w * LEN + k];
                if (cells[sq] === 0) masks.set(sq, (masks.get(sq) ?? 0) | (1 << i));
            }
        });
        const full = (1 << threats.length) - 1;
        const keys = [...masks.keys()];
        const scoreOf = new Map(keys.map(sq => [sq, cellScore(sq, side)]));
        const pairs = [];
        const seen = new Set();
        const add = (a, b) => {
            const key = a < b ? a * total + b : b * total + a;
            if (seen.has(key)) return;
            seen.add(key);
            pairs.push({ sqs: [a, b], rank: (scoreOf.get(a) ?? cellScore(a, side)) + (scoreOf.get(b) ?? cellScore(b, side)) });
        };
        const partners = topSingles(side, width + 2);
        for (const a of keys) {
            if (masks.get(a) === full) {
                // 1個でふさげる。もう1個は、点の大きい空きマス
                for (const b of partners) if (b !== a) add(a, b);
            }
        }
        for (let i = 0; i < keys.length; i++) {
            for (let j = i + 1; j < keys.length; j++) {
                if ((masks.get(keys[i]) | masks.get(keys[j])) === full) add(keys[i], keys[j]);
            }
        }
        pairs.sort((p, q) => q.rank - p.rank);
        return pairs.slice(0, width * 4).map(p => p.sqs);
    }

    // side が石2個を置く候補の組。first：1個目の候補の数、second：1個目ごとの2個目の候補の数
    function genPairs(side, first, second) {
        if (thr[3 - side] > 0) return coverPairs(side, second);
        const pairs = [];
        const seen = new Set();
        const firsts = topSingles(side, first);
        for (const a of firsts) {
            place(a, side);
            const seconds = topSingles(side, second);
            unplace(a);
            for (const b of seconds) {
                const key = a < b ? a * total + b : b * total + a;
                if (seen.has(key)) continue;
                seen.add(key);
                pairs.push([a, b]);
            }
        }
        return pairs;
    }

    // side が今すぐ勝てるなら、勝つ石の並び（1〜2個。1個のときは、点の大きい空きマスを足して2個にする）
    function winningCells(side) {
        if (thr[side] === 0) return null;
        let best = null;
        for (let w = 0; w < geo.count; w++) {
            if (cnt[side][w] < 4 || cnt[3 - side][w] !== 0) continue;
            const empty = [];
            for (let k = 0; k < LEN; k++) {
                const sq = geo.cells[w * LEN + k];
                if (cells[sq] === 0) empty.push(sq);
            }
            if (!best || empty.length < best.length) best = empty;
        }
        if (best.length === 1) {
            const extra = topSingles(side, 3).find(sq => sq !== best[0]);
            if (extra !== undefined) best.push(extra);
        }
        return best;
    }

    // side の手番の局面の点（side から見る）。side が 2個を置く前
    function search(side, depth, alpha, beta, ply, widths) {
        nodes++;
        if (nodes > limit) { aborted = true; return 0; }
        if (thr[side] > 0) return WIN - ply;
        if (empties < 2) return 0;
        const sign = side === 1 ? 1 : -1;
        if (depth <= 0 || ply >= MAX_PLY) {
            // 相手に勝てる窓があり、全部はふさげないなら負け
            if (thr[3 - side] > 0 && !coverPairs(side, 1).length) return -(WIN - ply - 1);
            return sign * score;
        }
        const pairs = genPairs(side, widths[0], widths[1]);
        if (!pairs.length) return -(WIN - ply - 1);
        let best = -Infinity;
        for (const [a, b] of pairs) {
            place(a, side);
            place(b, side);
            const v = -search(3 - side, depth - 1, -beta, -alpha, ply + 1, widths);
            unplace(b);
            unplace(a);
            if (aborted) return 0;
            if (v > best) {
                best = v;
                if (v > alpha) alpha = v;
                if (alpha >= beta) break;
            }
        }
        return best;
    }

    /**
     * 根の手（石2個の組）を、深さを 1 から増やしながら読む。節の数の上限を超えたら、最後まで読み切った深さの結果を返す
     * root：根の候補 [1個目の数, 2個目の数]、inner：根より先の候補
     * exact：すべての組の正確な点を出す（迷いを足す強さ用）。false なら、最善手以外の点は「それ以下」の目安
     */
    function analyze(side, { depth = 1, exact = true, nodeLimit = Infinity, root = [8, 6], inner = [5, 4] } = {}) {
        limit = nodeLimit;
        nodes = 0;
        aborted = false;
        const win = winningCells(side);
        if (win) return { scored: [{ sqs: win, score: WIN }], depth: 0, nodes: 0 };
        let rootPairs = genPairs(side, root[0], root[1]);
        if (!rootPairs.length) {
            // ふさぎきれない（負けの局面）。点の大きい順に置く
            const a = topSingles(side, 1)[0];
            if (a === undefined) return { scored: [], depth: 0, nodes: 0 };
            place(a, side);
            const b = topSingles(side, 1)[0];
            unplace(a);
            return { scored: b === undefined ? [] : [{ sqs: [a, b], score: -WIN }], depth: 0, nodes: 0 };
        }
        let scored = rootPairs.map(sqs => ({ sqs, score: 0 }));
        let reached = 0;
        for (let d = 1; d <= Math.max(1, depth); d++) {
            const result = [];
            let alpha = -Infinity;
            let ok = true;
            for (const [a, b] of rootPairs) {
                place(a, side);
                place(b, side);
                const v = -search(3 - side, d - 1, -Infinity, exact ? Infinity : -alpha, 1, inner);
                unplace(b);
                unplace(a);
                if (aborted) { ok = false; break; }
                result.push({ sqs: [a, b], score: v });
                if (!exact && v > alpha) alpha = v;
            }
            if (!ok) break;
            scored = result;
            reached = d;
            rootPairs = [...result].sort((p, q) => q.score - p.score).map(x => x.sqs);
            if (result.some(x => x.score >= WIN - MAX_PLY) && !exact) break;
        }
        return { scored, depth: reached, nodes };
    }

    for (let sq = 0; sq < total; sq++) if (board[sq]) place(sq, board[sq]);

    return {
        analyze,
        topSingles: (side, k) => topSingles(side, k),
        winningCells,
        evaluate: () => score
    };
}

/**
 * 局面を読む。
 *   board：盤（配列）／n：盤の一辺／side：手番の陣営（1・2）。石を2個置く手番として読む
 *   depth：読む深さ（手番の数）／exact・nodeLimit・root・inner：上を参照
 * 戻り値：{ scored: [{ sqs: [a, b], score }], depth, nodes }（score は手番の側から見た点。今すぐ勝てるときは、勝つ石の並びが入る）
 */
export function analyze(board, n, side, options = {}) {
    return createSearcher(board, n).analyze(side, options);
}

// 石の近くの空きマスのうち、点の増え方が大きい上位 k 個
export function topCells(board, n, side, k = 5) {
    return createSearcher(board, n).topSingles(side, k);
}

// side が今すぐ勝てるなら、勝つ石の並び（なければ null）
export function winningCells(board, n, side) {
    return createSearcher(board, n).winningCells(side);
}
