/**
 * 盤と、駒の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は 7×7 の格子のうち十字の33点（行 2〜4 の7点×3行と、列 2〜4 の3点×上下2行ずつ）。点の番号は r*7+c（r は上から、c は左から）
 * 駒：0 空き／1 がちょう／2 きつね。陣営（side）：1 きつね／2 がちょう。きつねの席は foxSeat（既定は席0。オンラインでは毎回ランダム）で、きつねが先手
 *
 * 線：縦横は、隣り合う点どうしに引かれる。「斜めの線あり」の盤（variant: 'diag'）では、(行+列) が偶数の点どうしに、斜めの線も引かれる
 * がちょうの動き：線でつながった隣の空き点へ、1つ。前（上）と横へだけ進める（斜めの盤では斜め前も）。後ろへは戻れない
 * きつねの動き：どの向きの隣の空き点へも1つ動く。または、隣のがちょうを、同じ線の向こう側の空き点へ飛び越して取る。
 *       取ったあと、続けて飛び越せるなら、同じ手番のうちに何回でも飛べる（途中で止まってもよい。取ることは義務ではない）
 * 勝ち：きつねが動けなくなれば、がちょうの勝ち。がちょうが MIN_GEESE 羽より少なくなれば（囲めなくなるので）、きつねの勝ち。
 *       がちょうの番に動かせるがちょうがなくても、きつねの勝ち。
 *       がちょうが前へ進まず（横にしか動かさず）STALL_LIMIT 回続けて動かしたら、きつねの勝ち（待つだけの手を止める。取られたとき・前へ進んだときに数え直す）
 * 引き分け：MAX_PLY 手に達したとき（ふつうは、その前に決着する）
 */

export const SIZE = 7;
export const CELLS = SIZE * SIZE;
export const MAX_PLY = 800;
export const STALL_LIMIT = 10;
export const MIN_GEESE = 6;

export const EMPTY = 0;
export const GOOSE = 1;
export const FOX = 2;
// 陣営
export const FOX_SIDE = 1;
export const GEESE_SIDE = 2;
export const SIDE_NAME = { 1: 'きつね', 2: 'がちょう' };

export const VARIANTS = ['ortho', 'diag'];
export const DEFAULT_VARIANT = 'ortho';
export const VARIANT_NAME = { ortho: '十字の盤', diag: '斜めの線あり' };
export const GEESE_COUNTS = [13, 15, 17];
export const DEFAULT_GEESE = 15;

export const normalizeVariant = (v) => (VARIANTS.includes(v) ? v : DEFAULT_VARIANT);
export const normalizeGeese = (n) => (GEESE_COUNTS.includes(Number(n)) ? Number(n) : DEFAULT_GEESE);
export const sideOfSeat = (seat, foxSeat = 0) => (seat === foxSeat ? FOX_SIDE : GEESE_SIDE);
export const otherSide = (side) => 3 - side;

export const rowOf = (sq) => Math.floor(sq / SIZE);
export const colOf = (sq) => sq % SIZE;
export const cellOf = (r, c) => r * SIZE + c;
const inCross = (r, c) => r >= 0 && r < SIZE && c >= 0 && c < SIZE && ((r >= 2 && r <= 4) || (c >= 2 && c <= 4));
export const isPoint = (sq) => sq >= 0 && sq < CELLS && inCross(rowOf(sq), colOf(sq));
export const POINTS = Array.from({ length: CELLS }, (_, i) => i).filter(isPoint);
export const CENTER = cellOf(3, 3);

// 「C2」のような呼び名（列は A〜G、行は下の端を 1 とする）
export const coordName = (sq) => `${'ABCDEFG'[colOf(sq)]}${SIZE - rowOf(sq)}`;

const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

// 盤の形ごとの表：steps[sq]＝隣の点 [{ to, dr, dc }]、jumps[sq]＝飛び越せる組 [{ over, land }]、gooseSteps[sq]＝がちょうの動き先（後ろへは戻れない）
const topologies = new Map();
export function topology(variant) {
    variant = normalizeVariant(variant);
    let t = topologies.get(variant);
    if (t) return t;
    const steps = Array.from({ length: CELLS }, () => []);
    const jumps = Array.from({ length: CELLS }, () => []);
    const gooseSteps = Array.from({ length: CELLS }, () => []);
    const edges = [];
    for (const sq of POINTS) {
        const r = rowOf(sq);
        const c = colOf(sq);
        const dirs = variant === 'diag' && (r + c) % 2 === 0 ? [...ORTHO, ...DIAG] : ORTHO;
        for (const [dr, dc] of dirs) {
            if (!inCross(r + dr, c + dc)) continue;
            const to = cellOf(r + dr, c + dc);
            steps[sq].push({ to, dr, dc });
            if (dr <= 0) gooseSteps[sq].push({ to, dr, dc });
            if (to > sq) edges.push([sq, to]);
            if (inCross(r + 2 * dr, c + 2 * dc)) jumps[sq].push({ over: to, land: cellOf(r + 2 * dr, c + 2 * dc), dr, dc });
        }
    }
    t = { variant, steps, jumps, gooseSteps, edges };
    topologies.set(variant, t);
    return t;
}

// 始めの並び：がちょうは下の3行（13羽）。15羽は、行3の両端に1羽ずつ、17羽はさらにその内側に1羽ずつ足す。きつねは真ん中
export function startBoard(geese = DEFAULT_GEESE) {
    geese = normalizeGeese(geese);
    const b = Array(CELLS).fill(EMPTY);
    for (const [r, c] of [[4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [4, 6], [5, 2], [5, 3], [5, 4], [6, 2], [6, 3], [6, 4]]) b[cellOf(r, c)] = GOOSE;
    if (geese >= 15) { b[cellOf(3, 0)] = GOOSE; b[cellOf(3, 6)] = GOOSE; }
    if (geese >= 17) { b[cellOf(3, 1)] = GOOSE; b[cellOf(3, 5)] = GOOSE; }
    b[CENTER] = FOX;
    return b;
}

export const countGeese = (board) => board.reduce((n, v) => n + (v === GOOSE ? 1 : 0), 0);
export const foxSquare = (board) => board.indexOf(FOX);

// がちょうの手 [{ from, to, path, caps, fwd（前へ進む手か） }]
export function gooseMoves(board, variant) {
    const t = topology(variant);
    const list = [];
    for (const from of POINTS) {
        if (board[from] !== GOOSE) continue;
        for (const s of t.gooseSteps[from]) {
            if (board[s.to] === EMPTY) list.push({ from, to: s.to, path: [from, s.to], caps: [], fwd: s.dr < 0 });
        }
    }
    return list;
}

/**
 * きつねの手 [{ from, to, path, caps }]。path は、きつねが通る点（始めの点から）。caps は、取るがちょうの点
 * 1歩の手と、飛び越えの連続（途中で止まる手も含む）をすべて返す。unique のとき、着く点と取る駒が同じ手は1つにまとめる（CPU の読み用）
 */
export function foxMoves(board, variant, from = foxSquare(board), unique = false) {
    const t = topology(variant);
    const list = [];
    if (from < 0) return list;
    for (const s of t.steps[from]) {
        if (board[s.to] === EMPTY) list.push({ from, to: s.to, path: [from, s.to], caps: [] });
    }
    const seen = unique ? new Set() : null;
    const path = [from];
    const caps = [];
    board[from] = EMPTY; // 動いている間は、元の点を空きとして扱う（輪になって戻ってこられる）
    const walk = (pos) => {
        for (const j of t.jumps[pos]) {
            if (board[j.over] !== GOOSE || board[j.land] !== EMPTY) continue;
            board[j.over] = EMPTY;
            path.push(j.land);
            caps.push(j.over);
            let keep = true;
            if (seen) {
                const key = `${j.land}:${[...caps].sort((x, y) => x - y).join(',')}`;
                if (seen.has(key)) keep = false;
                else seen.add(key);
            }
            if (keep) list.push({ from, to: j.land, path: [...path], caps: [...caps] });
            walk(j.land);
            caps.pop();
            path.pop();
            board[j.over] = GOOSE;
        }
    };
    walk(from);
    board[from] = FOX;
    return list;
}

export function movesOf(board, variant, side, unique = false) {
    return side === FOX_SIDE ? foxMoves(board, variant, foxSquare(board), unique) : gooseMoves(board, variant);
}

// 手を盤に反映する（盤を書き換える）。戻すときは undoMove に同じ手と、動かした駒の種類を渡す
export function applyMove(board, move) {
    const piece = board[move.from];
    board[move.from] = EMPTY;
    for (const sq of move.caps) board[sq] = EMPTY;
    board[move.to] = piece;
    return piece;
}

export function undoMove(board, move, piece) {
    board[move.to] = EMPTY;
    board[move.from] = piece;
    for (const sq of move.caps) board[sq] = GOOSE;
}

// きつねが、いま動けるか（1歩か飛び越え）
export function foxCanMove(board, variant, from = foxSquare(board)) {
    const t = topology(variant);
    if (from < 0) return false;
    for (const s of t.steps[from]) if (board[s.to] === EMPTY) return true;
    for (const j of t.jumps[from]) if (board[j.over] === GOOSE && board[j.land] === EMPTY) return true;
    return false;
}

// きつねが動ける先の広がり：きつねの点から、空き点だけをたどって行ける点の数（きつね自身は数えない）
export function foxRegion(board, variant, from = foxSquare(board)) {
    const t = topology(variant);
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length) {
        const p = stack.pop();
        for (const s of t.steps[p]) {
            if (board[s.to] === EMPTY && !seen.has(s.to)) {
                seen.add(s.to);
                stack.push(s.to);
            }
        }
    }
    return seen.size - 1;
}

export const samePath = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
