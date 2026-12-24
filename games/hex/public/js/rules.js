/**
 * 盤と、つながりの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 11×11 の菱形に並んだ六角形のマス。マスの番号は r*11+c（r は上から 0〜10、c は左から 0〜10）
 * 六角形は、(r, c) の隣が (r, c-1)・(r, c+1)・(r-1, c)・(r-1, c+1)・(r+1, c-1)・(r+1, c) の6つ（行が下がるごとに半マス右へずれる並び）
 * 石：0 空き／1 赤／2 青。赤は上の辺（r=0）と下の辺（r=10）、青は左の辺（c=0）と右の辺（c=10）をつなぐ
 * 赤が先手。赤の席は redSeat（既定は席0。スワップをすると入れ替わる。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 盤の大きさ（辺の長さ 7・9・11・13）と形（ひし形・三角）を選べる。マスの数はどの組み合わせでも違うので、盤の配列の長さから形が決まる
 * 三角の盤のマスは、行 r（0〜n-1）の列 c（0〜r）で、番号は r(r+1)/2+c。赤も青も、左・右・下の3つの辺をすべてつないだら勝ち
 * SIZE・CELLS・NEIGHBORS・rowOf などは、11 のひし形の盤のもの
 */

export const SIZE = 11;
export const CELLS = SIZE * SIZE;
export const EMPTY = 0;
export const RED = 1;
export const BLUE = 2;
export const colorOf = (seat, redSeat = 0) => (seat === redSeat ? RED : BLUE);
export const other = (color) => 3 - color;

export const rowOf = (sq) => Math.floor(sq / SIZE);
export const colOf = (sq) => sq % SIZE;
export const cellOf = (row, col) => row * SIZE + col;
export const inBoard = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE;

export const SIZES = [7, 9, 11, 13];
export const SHAPES = ['rhombus', 'triangle'];
export const normalizeSize = (size) => (SIZES.includes(Number(size)) ? Number(size) : SIZE);
export const normalizeShape = (shape) => (SHAPES.includes(shape) ? shape : 'rhombus');

// 隣のマスの向き（行・列の差）
const DIRS = {
    rhombus: [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, -1], [1, 0]],
    triangle: [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, 0], [1, 1]]
};

function buildGeometry(size, shape) {
    const triangle = shape === 'triangle';
    const rc = [];
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < (triangle ? r + 1 : size); c++) rc.push([r, c]);
    }
    const has = (r, c) => r >= 0 && r < size && c >= 0 && c < (triangle ? r + 1 : size);
    const index = (r, c) => (triangle ? r * (r + 1) / 2 + c : r * size + c);
    const neighbors = rc.map(([row, col]) => DIRS[shape].filter(([dr, dc]) => has(row + dr, col + dc)).map(([dr, dc]) => index(row + dr, col + dc)));
    // 「ブリッジ」：1つ飛ばしの位置で、共通の隣が2つあるマス。2つとも空いていれば、相手は両方は塞げないので、つながったのと同じ
    // 各要素は [相手のマス, 共通の隣, 共通の隣]
    const bridges = neighbors.map((near, sq) => {
        const list = [];
        const seen = new Set();
        for (const n of near) {
            for (const m of neighbors[n]) {
                if (m === sq || near.includes(m) || seen.has(m)) continue;
                const common = near.filter(x => neighbors[m].includes(x));
                if (common.length === 2) {
                    seen.add(m);
                    list.push([m, common[0], common[1]]);
                }
            }
        }
        return list;
    });
    // 色ごとの、つなぐ辺（ひし形は向かい合う2つ、三角は両方の色とも3つ）
    const edge = (test) => rc.map((_, sq) => sq).filter(sq => test(...rc[sq]));
    const three = triangle ? [edge((r, c) => c === 0), edge((r, c) => c === r), edge((r) => r === size - 1)] : null;
    const sides = {
        [RED]: three ?? [edge((r) => r === 0), edge((r) => r === size - 1)],
        [BLUE]: three ?? [edge((r, c) => c === 0), edge((r, c) => c === size - 1)]
    };
    const centerRow = triangle ? Math.round((size - 1) * 2 / 3) : (size - 1) / 2;
    const center = index(centerRow, triangle ? Math.floor(centerRow / 2) : (size - 1) / 2);
    return { size, shape, cells: rc.length, rc, has, index, neighbors, bridges, sides, center };
}

const geometries = new Map();   // マスの数 → 形

export function geometry(size = SIZE, shape = 'rhombus') {
    const n = normalizeSize(size);
    const kind = normalizeShape(shape);
    const cells = kind === 'triangle' ? n * (n + 1) / 2 : n * n;
    if (!geometries.has(cells)) geometries.set(cells, buildGeometry(n, kind));
    return geometries.get(cells);
}

SHAPES.forEach(shape => SIZES.forEach(size => geometry(size, shape)));

// 盤の配列（なければ 11 のひし形）の形
export const geometryOf = (board) => geometries.get(board?.length ?? CELLS) ?? geometry();

export const NEIGHBORS = geometry().neighbors;
export const BRIDGES = geometry().bridges;

export const emptyBoard = (size = SIZE, shape = 'rhombus') => Array(geometry(size, shape).cells).fill(EMPTY);

// 「C4」のような呼び名（列は A〜M、行は 1〜13）
export const coordName = (sq, geo = geometry()) => {
    const [r, c] = geo.rc[sq];
    return `${'ABCDEFGHIJKLM'[c]}${r + 1}`;
};

// color が目指す2つの辺：start 側と goal 側
export const onStartEdge = (color, sq) => (color === RED ? rowOf(sq) === 0 : colOf(sq) === 0);
export const onGoalEdge = (color, sq) => (color === RED ? rowOf(sq) === SIZE - 1 : colOf(sq) === SIZE - 1);

// color の石で、2つの辺をつなぐ一番短い道（マスの並び。始めの辺から終わりの辺の順）。つながっていなければ null
export function winPath(board, color) {
    const geo = geometryOf(board);
    if (geo.shape === 'triangle') return forkPath(board, color, geo);
    const [start, goal] = geo.sides[color];
    const goals = new Set(goal);
    const from = new Array(geo.cells).fill(-2);
    const queue = [];
    for (const sq of start) {
        if (board[sq] === color) {
            from[sq] = -1;
            queue.push(sq);
        }
    }
    for (let head = 0; head < queue.length; head++) {
        const sq = queue[head];
        if (goals.has(sq)) {
            const path = [];
            for (let at = sq; at !== -1; at = from[at]) path.push(at);
            return path.reverse();
        }
        for (const n of geo.neighbors[sq]) {
            if (board[n] === color && from[n] === -2) {
                from[n] = sq;
                queue.push(n);
            }
        }
    }
    return null;
}

// 三角の盤：3つの辺すべてに届く石の集まりがあれば、1つのマスから3つの辺への一番短い道を合わせたもの。なければ null
function forkPath(board, color, geo) {
    const trees = geo.sides[color].map(side => {
        const from = new Array(geo.cells).fill(-2);
        const dist = new Array(geo.cells).fill(Infinity);
        const queue = side.filter(sq => board[sq] === color);
        queue.forEach(sq => { from[sq] = -1; dist[sq] = 0; });
        for (let head = 0; head < queue.length; head++) {
            const sq = queue[head];
            for (const n of geo.neighbors[sq]) {
                if (board[n] !== color || from[n] !== -2) continue;
                from[n] = sq;
                dist[n] = dist[sq] + 1;
                queue.push(n);
            }
        }
        return { from, dist };
    });
    let best = -1;
    let bestSum = Infinity;
    for (let sq = 0; sq < geo.cells; sq++) {
        const sum = trees.reduce((total, tree) => total + tree.dist[sq], 0);
        if (sum < bestSum) {
            bestSum = sum;
            best = sq;
        }
    }
    if (best < 0) return null;
    const path = new Set();
    trees.forEach(({ from }) => { for (let at = best; at !== -1; at = from[at]) path.add(at); });
    return [...path];
}

export const isConnected = (board, color) => winPath(board, color) !== null;

// 勝った色（まだなら null）。ヘックスは引き分けがなく、盤が埋まれば必ずどちらかがつながる
export function winnerColor(board) {
    if (isConnected(board, RED)) return RED;
    if (isConnected(board, BLUE)) return BLUE;
    return null;
}

export const isEmptyAt = (board, sq) => Number.isInteger(sq) && sq >= 0 && sq < board.length && board[sq] === EMPTY;

export function legalMoves(board) {
    const list = [];
    for (let sq = 0; sq < board.length; sq++) if (board[sq] === EMPTY) list.push(sq);
    return list;
}

export function countStones(board) {
    let red = 0;
    let blue = 0;
    board.forEach(s => {
        if (s === RED) red++;
        else if (s === BLUE) blue++;
    });
    return { red, blue, empty: board.length - red - blue };
}

// 次に打つ色（赤と青の石の数が同じなら赤、赤が1つ多ければ青）
export const colorToMove = (board) => {
    const { red, blue } = countStones(board);
    return red === blue ? RED : BLUE;
};
