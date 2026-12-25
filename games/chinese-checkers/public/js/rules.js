/**
 * 盤と、駒の動きの判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は六角の星形で、穴は121個。17の行（上から 0〜16）に、穴が 1・2・3・4・13・12・11・10・9・10・11・12・13・4・3・2・1 個並ぶ。
 * 穴の位置は（行 row, 横 x）。x は半マス単位で、隣り合う穴の x は、同じ行なら ±2、上下の行なら ±1 ずれる（三角格子）。
 * 穴の番号は、上の行から左へ順に 0〜120。
 *
 * 向き（dir）は 0〜5 の6つ：0 右、1 右下、2 左下、3 左、4 左上、5 右上
 *
 * 星の6つの角（陣）：0 上、1 右上、2 右下、3 下、4 左下、5 左上（時計回り）。どの陣も穴が10個の三角形。
 * 向かい合う陣（c と (c+3)%6）が、たがいのゴール。
 * 駒の持ち主は席の番号 + 1（0 は空き）。
 */

export const HOLES_PER_ROW = [1, 2, 3, 4, 13, 12, 11, 10, 9, 10, 11, 12, 13, 4, 3, 2, 1];
export const ROWS = HOLES_PER_ROW.length;
export const PIECES = 10;
export const MAX_SEATS = 6;

// [行ごとの最初の x]
const ROW_START = [12, 11, 10, 9, 0, 1, 2, 3, 4, 3, 2, 1, 0, 9, 10, 11, 12];

export const HOLES = [];     // { row, x }
const INDEX = new Map();     // 'row,x' → 穴の番号
ROW_START.forEach((start, row) => {
    for (let k = 0; k < HOLES_PER_ROW[row]; k++) {
        const x = start + 2 * k;
        INDEX.set(`${row},${x}`, HOLES.length);
        HOLES.push({ row, x });
    }
});
export const CELLS = HOLES.length; // 121

export const holeAt = (row, x) => INDEX.get(`${row},${x}`) ?? -1;

// 向きごとの（行の差, x の差）
export const DIRS = [[0, 2], [1, 1], [1, -1], [0, -2], [-1, -1], [-1, 1]];

// NEIGHBOR[i][d]：穴 i の d の向きの隣（なければ -1）。JUMP[i][d]：その向きに隣を飛び越えて着く穴（なければ -1）
export const NEIGHBOR = HOLES.map(({ row, x }) => DIRS.map(([dr, dx]) => holeAt(row + dr, x + dx)));
export const JUMP = HOLES.map(({ row, x }) => DIRS.map(([dr, dx]) => holeAt(row + 2 * dr, x + 2 * dx)));

// 6つの陣の穴（10個ずつ）。三角形：先端の穴から、段ごとに 1・2・3・4 個
const triangle = (rows) => rows.flatMap(([row, xs]) => xs.map(x => holeAt(row, x)));
export const CORNERS = [
    triangle([[0, [12]], [1, [11, 13]], [2, [10, 12, 14]], [3, [9, 11, 13, 15]]]),
    triangle([[4, [18, 20, 22, 24]], [5, [19, 21, 23]], [6, [20, 22]], [7, [21]]]),
    triangle([[9, [21]], [10, [20, 22]], [11, [19, 21, 23]], [12, [18, 20, 22, 24]]]),
    triangle([[13, [9, 11, 13, 15]], [14, [10, 12, 14]], [15, [11, 13]], [16, [12]]]),
    triangle([[9, [3]], [10, [2, 4]], [11, [1, 3, 5]], [12, [0, 2, 4, 6]]]),
    triangle([[4, [0, 2, 4, 6]], [5, [1, 3, 5]], [6, [2, 4]], [7, [3]]])
];
export const opposite = (corner) => (corner + 3) % 6;

// どの穴がどの陣か（陣でなければ -1）
export const CORNER_OF = (() => {
    const list = Array(CELLS).fill(-1);
    CORNERS.forEach((holes, c) => holes.forEach(i => { list[i] = c; }));
    return list;
})();

// 人数ごとの、席から陣への割り当て（手番は席の順＝時計回り）。向かい合う陣どうしで、たがいのゴールになる
// 3人の陣のむかいは空き、5人は遊べない
export const SEAT_CORNERS = {
    2: [0, 3],
    3: [0, 2, 4],
    4: [1, 2, 4, 5],
    6: [0, 1, 2, 3, 4, 5]
};
export const PLAYER_COUNTS = [2, 3, 4, 6];
export const validPlayerCount = (n) => PLAYER_COUNTS.includes(n);

export const emptyBoard = () => new Int8Array(CELLS);

// 初期の配置：席の陣に、その席の駒を10個ずつ
export function initialBoard(playerCount) {
    const board = emptyBoard();
    SEAT_CORNERS[playerCount].forEach((corner, seat) => {
        CORNERS[corner].forEach(i => { board[i] = seat + 1; });
    });
    return board;
}

export const homeOf = (playerCount, seat) => SEAT_CORNERS[playerCount][seat];
export const goalOf = (playerCount, seat) => opposite(SEAT_CORNERS[playerCount][seat]);

// 画面で使う平面の座標（隣どうしの距離が 1。上が y の小さい側）
const SQ3_2 = Math.sqrt(3) / 2;
export const planeOf = (i) => [HOLES[i].x / 2, HOLES[i].row * SQ3_2];
export const CENTER = [6, 8 * SQ3_2];

// 穴 i の、向き d の隣に沿った「道のり」の距離（隣どうし 1）。CPU の評価と、テストの検算に使う
export function stepDistance(a, b) {
    const dr = Math.abs(HOLES[a].row - HOLES[b].row);
    const dx = Math.abs(HOLES[a].x - HOLES[b].x);
    // 三角格子の距離：行の差だけ斜めに進み、残りの x は横に進む
    return dr + Math.max(0, (dx - dr) / 2);
}

// at から向き d に飛んで着く穴（飛べなければ -1）。出発の駒は、呼ぶ側で盤から外しておく
// long（長跳び）：同じ線の上の離れた駒も、1個だけ、対称に跳び越える。駒までの空きと同じ数だけ、向こう側も空いていて、その先の穴に着く
export function jumpTarget(board, at, d, long = false) {
    let c = NEIGHBOR[at][d];
    let gap = 1;   // at から跳び越す駒までの歩数
    while (long && c >= 0 && !board[c]) {
        c = NEIGHBOR[c][d];
        gap++;
    }
    if (c < 0 || !board[c]) return -1;
    for (let k = 0; k < gap; k++) {
        c = NEIGHBOR[c][d];
        if (c < 0 || board[c]) return -1;
    }
    return c;
}

// 駒の動き：from にある駒が1手で着ける穴と、そこまでの道すじ（穴の番号の並び。先頭は from）
// - 歩く：隣の空きに1歩
// - 飛ぶ：隣の駒（だれの駒でもよい）を飛び越えて、すぐ向こうの空きに着く。着いた先から続けて何度でも飛べる（飛び越した駒は取らない）
// 歩いたあとに飛ぶことはできない。最短の道すじ（飛ぶ回数が最も少ない）を返す
export function reachFrom(board, from, long = false) {
    const owner = board[from];
    if (!owner) return [];
    const found = new Map();   // 着く穴 → 道すじ
    for (const to of NEIGHBOR[from]) {
        if (to >= 0 && !board[to]) found.set(to, [from, to]);
    }
    // 飛ぶ：幅優先。出発の穴は、動く駒がいなくなるので空きとして扱う
    board[from] = 0;
    const paths = new Map([[from, [from]]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        for (let d = 0; d < 6; d++) {
            const to = jumpTarget(board, at, d, long);
            if (to < 0 || paths.has(to)) continue;
            const path = [...paths.get(at), to];
            paths.set(to, path);
            queue.push(to);
            if (!found.has(to)) found.set(to, path);
        }
    }
    board[from] = owner;
    return [...found].map(([to, path]) => ({ to, path, jump: path.length > 2 || !NEIGHBOR[from].includes(to) }));
}

// 席 seat の駒の穴
export function piecesOf(board, seat) {
    const list = [];
    for (let i = 0; i < CELLS; i++) if (board[i] === seat + 1) list.push(i);
    return list;
}

// 席 seat の、すべての手：[{ from, to, path, jump }]
export function legalMoves(board, seat, long = false) {
    const moves = [];
    for (const from of piecesOf(board, seat)) {
        for (const m of reachFrom(board, from, long)) moves.push({ from, ...m });
    }
    return moves;
}

/**
 * 道すじが正しいか確かめる。正しければ { ok: true, from, to, jump }、だめなら { ok: false, reason }
 * - 長さ2で隣の空きへ：歩く
 * - 長さ2以上で、どの区間も「隣の駒を飛び越えて、すぐ向こうの空きへ」：飛ぶ（同じ穴に2度は着かない）
 */
export function checkPath(board, seat, path, long = false) {
    if (!Array.isArray(path) || path.length < 2 || path.length > 60 || !path.every(i => Number.isInteger(i) && i >= 0 && i < CELLS)) {
        return { ok: false, reason: '道すじが正しくありません' };
    }
    const from = path[0];
    if (board[from] !== seat + 1) return { ok: false, reason: 'そこにはあなたの駒がありません' };
    if (path.length === 2 && NEIGHBOR[from].includes(path[1])) {
        return board[path[1]] ? { ok: false, reason: 'そこには駒があります' } : { ok: true, from, to: path[1], jump: false };
    }
    const seen = new Set([from]);
    // 長跳びは、出発の駒を外した盤で、着く穴に飛べる向きがあるかを見る
    const lifted = long ? Int8Array.from(board) : null;
    if (lifted) lifted[from] = 0;
    for (let k = 1; k < path.length; k++) {
        const a = path[k - 1];
        const b = path[k];
        if (lifted) {
            if (seen.has(b) || !DIRS.some((_, d) => jumpTarget(lifted, a, d, true) === b)) return { ok: false, reason: '飛べない道すじです' };
            seen.add(b);
            continue;
        }
        const d = JUMP[a].indexOf(b);
        if (d < 0) return { ok: false, reason: '飛べない道すじです' };
        const over = NEIGHBOR[a][d];
        // 出発の穴は、動く駒がいなくなって空き
        const occupied = (i) => i !== from && board[i] !== 0;
        if (!occupied(over)) return { ok: false, reason: '飛び越す駒がありません' };
        if (occupied(b) || seen.has(b)) return { ok: false, reason: '着く穴が空いていません' };
        seen.add(b);
    }
    return { ok: true, from, to: path.at(-1), jump: true };
}

// 席 seat の勝ち：自分の駒10個がすべてゴールの陣に入った。または、ゴールの穴がすべてふさがり、自分の駒がそのうち9個以上
// （相手の駒が1つ居座って、入れなくなるのを防ぐ）
// blockedWin（新しい対局の設定）：ゴールの穴がすべてふさがり、自分でない駒がどれも、元の持ち主の陣に残っている駒で、
// 自分の駒が1個以上あり、自分の陣に自分の駒が残っていなければ勝ち（相手が自分の陣の駒を2個以上動かさないと、決着しないのを防ぐ）
// 自分の陣から出し切ることを条件にするのは、序盤に空いた穴へ1個入れただけで勝ちにしないため
export function hasWon(board, seat, playerCount, blockedWin = false) {
    const corner = goalOf(playerCount, seat);
    let mine = 0;
    let filled = 0;
    let movedOthers = 0;   // ゴールにいる、元の陣でない所の他人の駒
    for (const i of CORNERS[corner]) {
        const owner = board[i];
        if (!owner) continue;
        filled++;
        if (owner === seat + 1) mine++;
        else if (homeOf(playerCount, owner - 1) !== corner) movedOthers++;
    }
    if (mine === PIECES) return true;
    if (filled !== PIECES) return false;
    if (mine >= PIECES - 1) return true;
    return blockedWin && mine >= 1 && movedOthers === 0 && CORNERS[homeOf(playerCount, seat)].every(i => board[i] !== seat + 1);
}

// ゴールの陣に入っている自分の駒の数
export function inGoalCount(board, seat, playerCount) {
    return CORNERS[goalOf(playerCount, seat)].filter(i => board[i] === seat + 1).length;
}

// 「呼び名」（図やログ用）：上から何段目の、左から何番目の穴か
export function holeName(i) {
    const { row, x } = HOLES[i];
    const start = ROW_START[row];
    return `${row + 1}段${(x - start) / 2 + 1}番`;
}
