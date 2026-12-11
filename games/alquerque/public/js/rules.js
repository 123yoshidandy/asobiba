/**
 * 盤と、駒の動き・取り・勝ち負けの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * アルケルク（中世スペインの古典）。盤は 5×5 の格子の交点で、マスの番号は r*5+c（r は上から、c は左から）。駒：0 空き／1 黒／2 白
 * 線：縦と横の線は全部の点にある。斜めの線があるのは、r+c が偶数の点だけ（格子の点を1つおきに結ぶ）。斜めは、その点どうしの間にだけ引かれる
 * 陣営（side）は駒と同じ 1（黒）・2（白）。黒の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダム）。黒が先に動かす
 *
 * 始めの並び：各12個。黒は下の2段（10個）と、真ん中の段の右の2つ。白は上の2段と、真ん中の段の左の2つ。真ん中の点（C3）だけが空き
 * 動き：線に沿って、隣の空きの点へ1つ動く（どの向きにも動ける。前だけ、という決まりはない）
 * 取り：線に沿って、隣の相手の駒を飛び越えて、そのすぐ向こうの空きの点に止まる。飛び越えた駒は、その場で盤から取る
 *       飛び越えたあと、同じ駒でさらに飛び越せるなら、続けて飛ぶ（向きを変えてもよい）。飛べる間は飛びつづけ、飛べなくなったところで手が終わる
 * 取る義務：取れる手が1つでもあるときは、取る手のどれかを指す（取らない動きは指せない）。どの取りを選ぶかは自由（いちばん多く取る必要はない）
 * 勝ち：相手の駒を全部取る、または、相手の番に相手が動けなければ勝ち
 * 引き分け：同じ局面（駒の並びと手番）が3回現れたとき／取りが起きないまま、両者あわせて 60 手続いたとき
 */

export const N = 5;
export const CELLS = N * N;

export const EMPTY = 0;
export const FIRST = 1;          // 黒の駒・陣営（先に動かす）
export const SECOND = 2;         // 白の駒・陣営
export const SIDE_NAME = { 1: '黒', 2: '白' };
export const QUIET_LIMIT = 60;   // 取りのない手がこの数だけ続いたら引き分け
export const REPEAT_LIMIT = 3;   // 同じ局面がこの回数現れたら引き分け

export const sideOfSeat = (seat, firstSeat = 0) => (seat === firstSeat ? FIRST : SECOND);
export const otherSide = (side) => 3 - side;

export const rowOf = (sq) => Math.floor(sq / N);
export const colOf = (sq) => sq % N;
export const cellOf = (row, col) => row * N + col;
// 斜めの線がある点か
export const hasDiagonals = (sq) => (rowOf(sq) + colOf(sq)) % 2 === 0;

// 「列（左から A）・段（下から 1）」の呼び名
export const coordName = (sq) => `${'ABCDE'[colOf(sq)]}${N - rowOf(sq)}`;

const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const inside = (r, c) => r >= 0 && r < N && c >= 0 && c < N;

// 点ごとの、線でつながる隣の点（STEP_TO）と、飛び越えの [飛び越える点, 止まる点]（JUMP_TABLE）
export const STEP_TO = [];
export const JUMP_TABLE = [];
for (let sq = 0; sq < CELLS; sq++) {
    const r = rowOf(sq);
    const c = colOf(sq);
    const steps = [];
    const jumps = [];
    for (const [dr, dc] of hasDiagonals(sq) ? [...ORTHO, ...DIAG] : ORTHO) {
        if (!inside(r + dr, c + dc)) continue;
        steps.push(cellOf(r + dr, c + dc));
        if (inside(r + 2 * dr, c + 2 * dc)) jumps.push([cellOf(r + dr, c + dc), cellOf(r + 2 * dr, c + 2 * dc)]);
    }
    STEP_TO.push(steps);
    JUMP_TABLE.push(jumps);
}

// 始めの並び
export function startBoard() {
    const board = Array(CELLS).fill(EMPTY);
    for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
            if (r === 2 && c === 2) continue;
            const top = r < 2 || (r === 2 && c < 2);
            board[cellOf(r, c)] = top ? SECOND : FIRST;
        }
    }
    return board;
}

// 手は { from, to, path, over, capture }。path は止まった点の並び（始めの点を含む。連続ジャンプなら、着地ごとの点）、over は飛び越えた駒の点の並び
const makeMove = (path, over) => ({ from: path[0], to: path[path.length - 1], path, over, capture: over.length });

// 駒 from の取りの手（連続ジャンプを最後までたどった手。飛べる間は止まれない）
export function capturesFrom(board, from) {
    const side = board[from];
    const list = [];
    if (!side) return list;
    const enemy = otherSide(side);
    const work = [...board];
    work[from] = EMPTY;
    const path = [from];
    const over = [];
    const walk = (cur) => {
        let jumped = false;
        for (const [mid, land] of JUMP_TABLE[cur]) {
            if (work[mid] !== enemy || work[land] !== EMPTY) continue;
            jumped = true;
            work[mid] = EMPTY;
            path.push(land);
            over.push(mid);
            walk(land);
            over.pop();
            path.pop();
            work[mid] = enemy;
        }
        if (!jumped && over.length) list.push(makeMove([...path], [...over]));
    };
    walk(from);
    return list;
}

// 駒 from の取らない動き（隣の空きの点へ1つ）
export function stepsFrom(board, from) {
    if (!board[from]) return [];
    return STEP_TO[from].filter(to => board[to] === EMPTY).map(to => makeMove([from, to], []));
}

// side の指せるすべての手。取れるなら取る手だけ
export function legalMoves(board, side) {
    const captures = [];
    for (let from = 0; from < CELLS; from++) {
        if (board[from] === side) captures.push(...capturesFrom(board, from));
    }
    if (captures.length) return captures;
    const steps = [];
    for (let from = 0; from < CELLS; from++) {
        if (board[from] === side) steps.push(...stepsFrom(board, from));
    }
    return steps;
}

// 手の並び（path）が同じ手を探す（なければ null）
export function findMove(board, side, path) {
    if (!Array.isArray(path) || path.length < 2) return null;
    return legalMoves(board, side).find(m => m.path.length === path.length && m.path.every((sq, i) => sq === path[i])) ?? null;
}

// 盤上の駒の数 { 1: 黒, 2: 白 }
export function countPieces(board) {
    const counts = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) counts[v]++; });
    return counts;
}

// 動かした後の盤（新しい配列）と、取れた駒
export function boardAfter(board, move) {
    const next = [...board];
    next[move.to] = next[move.from];
    if (move.to !== move.from) next[move.from] = EMPTY;
    move.over.forEach(sq => { next[sq] = EMPTY; });
    return { board: next, taken: [...move.over] };
}

// 手の途中まで動かした盤（画面の連続ジャンプの途中表示用）。path の先頭から count 個の点まで進めた形（count は 1 以上）
export function boardAtStep(board, path, count) {
    const next = [...board];
    const piece = next[path[0]];
    next[path[0]] = EMPTY;
    for (let i = 1; i < count; i++) {
        const a = path[i - 1];
        const b = path[i];
        if (Math.abs(rowOf(a) - rowOf(b)) === 2 || Math.abs(colOf(a) - colOf(b)) === 2) next[cellOf((rowOf(a) + rowOf(b)) / 2, (colOf(a) + colOf(b)) / 2)] = EMPTY;
    }
    next[path[count - 1]] = piece;
    return next;
}

// 局面の見分け（引き分けの数え方に使う）：駒の並びと手番の陣営
export const positionKey = (board, side) => `${board.join('')}${side}`;
