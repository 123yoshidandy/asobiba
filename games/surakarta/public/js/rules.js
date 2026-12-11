/**
 * 盤と、駒の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 6×6。マスの番号は r*6+c（r は上から、c は左から）。駒：0 空き／1 先手（黒）／2 後手（白）。陣営（side）は駒と同じ 1・2
 * 始めの並び：先手（黒）は下の2段（12個）、後手（白）は上の2段（12個）。先手が先に動かす
 *
 * ループ（スラカルタの目印）：盤の外の4つの隅に、線をつなぐ円弧がある。2本のループができる
 *   ループ 0（内側の線の輪）：上から2本目と下から2本目の横線・左から2本目と右から2本目の縦線を、隅の小さな円弧でつないだ輪
 *   ループ 1（外側の輪）：上から3本目と下から3本目の横線・左から3本目と右から3本目の縦線を、隅の大きな円弧でつないだ輪
 *   どちらも、24 の位置を一周する閉じた輪（交わる点は、輪の上で2回通る）。四隅のマスはどのループにも載らない
 * 動き：
 *   ふつうの動き：隣り合う8方向のどれかの空きマスへ1マス
 *   取る動き：自分の駒が載っているループに沿って、どちらの向きにでも、空きのマスを（自分の駒の元の位置も空きとして）いくつでも通り過ぎ、
 *            最初にぶつかった駒が相手の駒なら、それを取ってそのマスに止まる。自分の駒にぶつかったら、その向きには進めない
 *            ループの角（円弧）を曲がってもよく、別の線に乗り換えて進める。取る動きは、ループ上で相手の駒に当たるときだけできる
 * 勝ち：相手の駒をすべて取った側の勝ち。動かせる駒がない側は負け。同じ局面（手番も同じ）が3回出たら引き分け。MAX_PLY 手に達しても引き分け
 */

export const N = 6;
export const CELLS = N * N;
export const MAX_PLY = 300;
export const LOOP_LEN = 4 * N;

export const EMPTY = 0;
export const FIRST = 1;          // 先手（黒）
export const SECOND = 2;         // 後手（白）
export const SIDE_NAME = { 1: '先手（黒）', 2: '後手（白）' };
export const COLOR_NAME = { 1: '黒', 2: '白' };

export const sideOfSeat = (seat, firstSeat = 0) => (seat === firstSeat ? FIRST : SECOND);
export const otherSide = (side) => 3 - side;

export const rowOf = (sq) => Math.floor(sq / N);
export const colOf = (sq) => sq % N;
export const cellOf = (row, col) => row * N + col;

// 8方向
export const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];

// ループ：マスの番号を、輪の順に24個並べたもの。LOOPS[0] が内側の線の輪、LOOPS[1] が外側の輪
// k = 1（内側）か 2（外側）。上の線 k → 右の線 N-1-k → 下の線 N-1-k（右から左）→ 左の線 k（下から上）の順に一周する
function buildLoop(k) {
    const j = N - 1 - k;
    const cells = [];
    for (let c = 0; c < N; c++) cells.push(cellOf(k, c));
    for (let r = 0; r < N; r++) cells.push(cellOf(r, j));
    for (let c = N - 1; c >= 0; c--) cells.push(cellOf(j, c));
    for (let r = N - 1; r >= 0; r--) cells.push(cellOf(r, k));
    return cells;
}
export const LOOPS = [buildLoop(1), buildLoop(2)];

// 輪の上で、マス sq が現れる位置の一覧 [{ loop, index }]（0〜2回ずつ。交わる点は2回）
export const LOOP_SLOTS = (() => {
    const slots = Array.from({ length: CELLS }, () => []);
    LOOPS.forEach((cells, loop) => cells.forEach((sq, index) => slots[sq].push({ loop, index })));
    return slots;
})();

// 始めの並び
export function startBoard() {
    const b = Array(CELLS).fill(EMPTY);
    for (let c = 0; c < N; c++) {
        b[cellOf(0, c)] = SECOND;
        b[cellOf(1, c)] = SECOND;
        b[cellOf(N - 2, c)] = FIRST;
        b[cellOf(N - 1, c)] = FIRST;
    }
    return b;
}

// マスの呼び名（筋は左から a〜f、段は下から 1〜6。チェスと同じ）
export const coordName = (sq) => `${'abcdef'[colOf(sq)]}${N - rowOf(sq)}`;

// 駒 from が取れる相手の駒のマス（ループに沿って、どちらの向きにも。昇順）
export function captureTargets(board, from) {
    const side = board[from];
    const found = new Set();
    if (!side) return [];
    for (const { loop, index } of LOOP_SLOTS[from]) {
        const cells = LOOPS[loop];
        for (const dir of [1, -1]) {
            for (let step = 1; step < LOOP_LEN; step++) {
                const sq = cells[((index + dir * step) % LOOP_LEN + LOOP_LEN) % LOOP_LEN];
                if (sq === from) continue;          // 自分の元の位置は空きとして通れる
                const v = board[sq];
                if (v === EMPTY) continue;
                if (v !== side) found.add(sq);
                break;
            }
        }
    }
    return [...found].sort((a, b) => a - b);
}

// 駒 from が to を取るときに通る空きマス（最も短い道。取れなければ null。図の説明に使う）
export function captureRoute(board, from, to) {
    const side = board[from];
    let best = null;
    for (const { loop, index } of LOOP_SLOTS[from]) {
        const cells = LOOPS[loop];
        for (const dir of [1, -1]) {
            const passed = [];
            for (let step = 1; step < LOOP_LEN; step++) {
                const sq = cells[((index + dir * step) % LOOP_LEN + LOOP_LEN) % LOOP_LEN];
                if (sq === from) { passed.push(sq); continue; }
                const v = board[sq];
                if (v === EMPTY) { passed.push(sq); continue; }
                if (v !== side && sq === to && (!best || passed.length < best.length)) best = passed.filter(p => p !== from);
                break;
            }
        }
    }
    return best;
}

// 駒 from の1マスの動き先（空きマスだけ）
export function stepTargets(board, from) {
    const list = [];
    const r0 = rowOf(from);
    const c0 = colOf(from);
    for (const [dr, dc] of DIRS) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= N || c < 0 || c >= N) continue;
        const to = cellOf(r, c);
        if (board[to] === EMPTY) list.push(to);
    }
    return list;
}

// 駒 from の動き先（マスの並び）。取れる手（相手の駒のあるマス）も含む
export function destinationsFrom(board, from) {
    if (!board[from]) return [];
    return [...stepTargets(board, from), ...captureTargets(board, from)];
}

// side の動けるすべての手 [{ from, to, capture（相手の駒を取るなら 1） }]
export function legalMoves(board, side) {
    const list = [];
    for (let from = 0; from < board.length; from++) {
        if (board[from] !== side) continue;
        for (const to of destinationsFrom(board, from)) list.push({ from, to, capture: board[to] ? 1 : 0 });
    }
    return list;
}

export function movesFrom(board, side, from) {
    if (board[from] !== side) return [];
    return destinationsFrom(board, from).map(to => ({ from, to, capture: board[to] ? 1 : 0 }));
}

// 盤上の駒の数 { 1: 先手, 2: 後手 }
export function countPieces(board) {
    const counts = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) counts[v]++; });
    return counts;
}

// 動かした後の盤（新しい配列）と、取った駒
export function boardAfter(board, from, to) {
    const next = [...board];
    const taken = board[to] ? [to] : [];
    next[to] = next[from];
    next[from] = EMPTY;
    return { board: next, taken };
}

// ループの絵のための道（SVG の d 属性。単位はマス。マス (r, c) の中心は (c+0.5, r+0.5)）
// 上の線を左→右、右上の円弧、右の線を上→下、右下の円弧、下の線を右→左、左下の円弧、左の線を下→上、左上の円弧。円弧は隅へ膨らむ
export function loopPathD(k) {
    const a = k + 0.5;              // 上・左の線の位置
    const b = N - k - 0.5;          // 下・右の線の位置
    const lo = 0.5;
    const hi = N - 0.5;
    return [
        `M ${lo} ${a}`, `H ${hi}`, `A ${k} ${k} 0 0 0 ${b} ${lo}`,
        `V ${hi}`, `A ${k} ${k} 0 0 0 ${hi} ${b}`,
        `H ${lo}`, `A ${k} ${k} 0 0 0 ${a} ${hi}`,
        `V ${lo}`, `A ${k} ${k} 0 0 0 ${lo} ${a}`, 'Z'
    ].join(' ');
}

// 局面の印（盤と手番から作る32ビットの整数。同じ局面かの判定に使う）
const ZOBRIST = (() => {
    const table = [];
    let s = 0x2545F491;
    for (let i = 0; i < CELLS * 3 + 2; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        table.push(s ^ Math.imul(s >>> 15, 0x2c1b3c6d));
    }
    return table;
})();

export function positionHash(board, side) {
    let h = ZOBRIST[CELLS * 3 + (side === FIRST ? 0 : 1)];
    for (let i = 0; i < board.length; i++) {
        const v = board[i];
        if (v) h ^= ZOBRIST[i * 3 + v];
    }
    return h >>> 0;
}
