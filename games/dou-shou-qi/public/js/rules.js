/**
 * 盤と、駒の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・テスト・CPU で共通に使う）
 *
 * 盤は 7列×9行。マスの番号は r*7+c（r は上から、c は左から）。盤の中は plain な配列で、駒は数で表す：
 *   0 空き／1〜8 先手の駒（下側）／9〜16 後手の駒（上側）。駒の種類は 1 ネズミ・2 ネコ・3 オオカミ・4 イヌ・5 ヒョウ・6 トラ・7 ライオン・8 ゾウ
 *   後手の駒は 8 を足した数。陣営（side）は 1 先手・2 後手
 * 先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダム）。先手が先に動かす
 *
 * 地形：真ん中に川が2つ（行3〜5・列1,2 と 列4,5）。両端の中央に巣（0,3）と（8,3）。巣の前と左右の3マスが罠
 * 動き：どの駒も、縦か横に1マス。自分の巣には入れない。川に入れるのはネズミだけ
 * 取り：強さ順に ゾウ>ライオン>トラ>ヒョウ>イヌ>オオカミ>ネコ>ネズミ。同じ強さか弱い駒を取れる。ただしネズミはゾウを取れ、ゾウはネズミを取れない
 *       ネズミは川の中にいる間、陸の駒を取れず、陸の駒からも取られない（川の中のネズミ同士は取り合える）
 *       相手の罠に入った駒は強さが 0 になり、どの駒にでも取られる（自分の罠は何も起きない）
 * 跳び：ライオンとトラは、川を縦（3マス）か横（2マス）に跳び越えられる。川の中にネズミ（どちらの陣営でも）がいると跳べない。跳んだ先に相手の駒がいれば取れる
 * 勝ち：相手の巣に入る／相手の駒をすべて取る／相手に動かせる駒がない（動かせない側の負け）
 * 引き分け：同じ局面（手番も同じ）が3回出たとき。MAX_PLY 手に達したときは、残った駒の強さの合計が多い側の勝ち（同じなら引き分け）
 */

export const COLS = 7;
export const ROWS = 9;
export const CELLS = COLS * ROWS;
export const MAX_PLY = 300;

export const EMPTY = 0;
export const FIRST = 1;          // 先手の駒・陣営（盤の下側）
export const SECOND = 2;         // 後手の駒・陣営（盤の上側）
export const SIDE_NAME = { 1: '先手', 2: '後手' };

export const RAT = 1;
export const CAT = 2;
export const WOLF = 3;
export const DOG = 4;
export const LEOPARD = 5;
export const TIGER = 6;
export const LION = 7;
export const ELEPHANT = 8;
export const TYPES = [RAT, CAT, DOG, WOLF, LEOPARD, TIGER, LION, ELEPHANT];
export const ANIMAL_NAME = { 1: 'ネズミ', 2: 'ネコ', 3: 'オオカミ', 4: 'イヌ', 5: 'ヒョウ', 6: 'トラ', 7: 'ライオン', 8: 'ゾウ' };

export const pieceSide = (p) => (p === 0 ? 0 : p > 8 ? 2 : 1);
export const pieceType = (p) => (p > 8 ? p - 8 : p);
export const makePiece = (side, type) => (side === 2 ? type + 8 : type);
export const otherSide = (side) => 3 - side;
export const sideOfSeat = (seat, firstSeat = 0) => (seat === firstSeat ? FIRST : SECOND);

export const rowOf = (sq) => Math.floor(sq / COLS);
export const colOf = (sq) => sq % COLS;
export const cellOf = (row, col) => row * COLS + col;

// ---- 地形 ----

export const WATER = new Uint8Array(CELLS);
export const TRAP_OWNER = new Uint8Array(CELLS);   // 罠を置いた側（その側の巣を守る罠）。0 は罠でない
export const DEN_OWNER = new Uint8Array(CELLS);
export const DEN = { 1: cellOf(8, 3), 2: cellOf(0, 3) };

for (let r = 3; r <= 5; r++) for (const c of [1, 2, 4, 5]) WATER[cellOf(r, c)] = 1;
DEN_OWNER[DEN[1]] = 1;
DEN_OWNER[DEN[2]] = 2;
[cellOf(8, 2), cellOf(8, 4), cellOf(7, 3)].forEach(sq => { TRAP_OWNER[sq] = 1; });
[cellOf(0, 2), cellOf(0, 4), cellOf(1, 3)].forEach(sq => { TRAP_OWNER[sq] = 2; });

export const isWater = (sq) => WATER[sq] === 1;
export const trapOwner = (sq) => TRAP_OWNER[sq];
export const denOwner = (sq) => DEN_OWNER[sq];

// 始めの並び：後手は上、先手は上下左右を反対にした位置
const SETUP_SECOND = [
    [0, 0, LION], [0, 6, TIGER], [1, 1, DOG], [1, 5, CAT],
    [2, 0, RAT], [2, 2, LEOPARD], [2, 4, WOLF], [2, 6, ELEPHANT]
];

export function startBoard() {
    const b = Array(CELLS).fill(EMPTY);
    for (const [r, c, t] of SETUP_SECOND) {
        b[cellOf(r, c)] = makePiece(SECOND, t);
        b[cellOf(ROWS - 1 - r, COLS - 1 - c)] = makePiece(FIRST, t);
    }
    return b;
}

// 「列・行」の呼び名（先手から見て、列は右から 1〜7、行は下から 1〜9）
export const coordName = (sq) => `${COLS - colOf(sq)}${ROWS - rowOf(sq)}`;

// ---- 動き ----

const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

// 各マスの隣のマスと、ライオン・トラの跳び先（to と、跳び越える川のマス）
export const NEIGHBORS = Array.from({ length: CELLS }, (_, sq) => {
    const list = [];
    for (const [dr, dc] of DIRS) {
        const r = rowOf(sq) + dr;
        const c = colOf(sq) + dc;
        if (r >= 0 && r < ROWS && c >= 0 && c < COLS) list.push(cellOf(r, c));
    }
    return list;
});

export const JUMPS = Array.from({ length: CELLS }, (_, sq) => {
    const list = [];
    if (WATER[sq]) return list;
    for (const [dr, dc] of DIRS) {
        let r = rowOf(sq) + dr;
        let c = colOf(sq) + dc;
        const over = [];
        while (r >= 0 && r < ROWS && c >= 0 && c < COLS && WATER[cellOf(r, c)]) {
            over.push(cellOf(r, c));
            r += dr;
            c += dc;
        }
        if (over.length && r >= 0 && r < ROWS && c >= 0 && c < COLS) list.push({ to: cellOf(r, c), over });
    }
    return list;
});

// その場所での強さ（相手の罠の上は 0）
const effectiveRank = (p, sq) => {
    const trap = TRAP_OWNER[sq];
    return trap && trap !== pieceSide(p) ? 0 : pieceType(p);
};

// ap（asq にいる）が dp（dsq にいる）を取れるか（別の陣営の駒であること）
export function canCapture(ap, asq, dp, dsq) {
    if (WATER[asq] !== WATER[dsq]) return false;       // 川の中と陸では取り合えない
    const at = pieceType(ap);
    const dt = pieceType(dp);
    const ar = effectiveRank(ap, asq);
    const dr = effectiveRank(dp, dsq);
    if (at === RAT && dt === ELEPHANT) return ar > 0 || dr === 0;
    if (at === ELEPHANT && dt === RAT) return dr === 0;
    return ar >= dr;
}

/**
 * side のすべての手を out（Int32Array。from*64+to）に書いて、数を返す
 * 盤は配列でも Int8Array でもよい
 */
export function generateMoves(board, side, out) {
    let n = 0;
    const ownDen = DEN[side];
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (!p || pieceSide(p) !== side) continue;
        const type = pieceType(p);
        const near = NEIGHBORS[sq];
        for (let i = 0; i < near.length; i++) {
            const to = near[i];
            if (to === ownDen) continue;
            if (WATER[to] && type !== RAT) continue;
            const q = board[to];
            if (q && (pieceSide(q) === side || !canCapture(p, sq, q, to))) continue;
            out[n++] = (sq << 6) | to;
        }
        if (type === TIGER || type === LION) {
            const jumps = JUMPS[sq];
            for (let i = 0; i < jumps.length; i++) {
                const { to, over } = jumps[i];
                if (over.some(o => board[o])) continue;      // 川の中にネズミがいると跳べない
                const q = board[to];
                if (q && (pieceSide(q) === side || !canCapture(p, sq, q, to))) continue;
                out[n++] = (sq << 6) | to;
            }
        }
    }
    return n;
}

const SCRATCH = new Int32Array(512);

// side の動けるすべての手 [{ from, to, capture（取れる駒の種類。取れないなら 0） }]
export function legalMoves(board, side) {
    const n = generateMoves(board, side, SCRATCH);
    const list = [];
    for (let i = 0; i < n; i++) {
        const from = SCRATCH[i] >> 6;
        const to = SCRATCH[i] & 63;
        list.push({ from, to, capture: board[to] ? pieceType(board[to]) : 0 });
    }
    return list;
}

export function movesFrom(board, side, from) {
    return legalMoves(board, side).filter(m => m.from === from);
}

// 盤上の駒の数 { 1: 先手, 2: 後手 }
export function countPieces(board) {
    const counts = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) counts[pieceSide(v)]++; });
    return counts;
}

// 残った駒の強さ（種類の数）の合計 { 1: 先手, 2: 後手 }
export function strengthOf(board) {
    const sums = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) sums[pieceSide(v)] += pieceType(v); });
    return sums;
}

// 動かした後の盤（新しい配列）と、取れた駒（なければ 0）
export function boardAfter(board, from, to) {
    const next = [...board];
    const taken = next[to];
    next[to] = next[from];
    next[from] = EMPTY;
    return { board: next, taken };
}

// 局面の印（盤と手番から作る32ビットの整数。同じ局面かの判定に使う）
const ZOBRIST = (() => {
    const table = [];
    let s = 0x2545F491;
    for (let i = 0; i < CELLS * 17 + 2; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        table.push(s ^ Math.imul(s >>> 15, 0x2c1b3c6d));
    }
    return table;
})();

export function positionHash(board, side) {
    let h = ZOBRIST[CELLS * 17 + (side === FIRST ? 0 : 1)];
    for (let i = 0; i < board.length; i++) {
        const v = board[i];
        if (v) h ^= ZOBRIST[i * 17 + v];
    }
    return h >>> 0;
}
