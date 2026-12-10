/**
 * 盤の形と、ミル・動ける先の判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は入れ子の3つの正方形（外・中・内）の上の24点。点の番号は ring*8 + j
 *   ring：0 外・1 中・2 内
 *   j：正方形の左上から時計回りに 0 左上・1 上・2 右上・3 右・4 右下・5 下・6 左下・7 左
 * 点の名前は、列 a〜g（左から）と行 1〜7（下から）。外の左上が a7、中心（盤にはない）が d4
 * 駒：0 なし／1 白（先手）／2 黒（後手）。先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 */

export const POINTS = 24;
export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export const PIECES = 9;           // 各自の手持ちの駒
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? WHITE : BLACK);
export const other = (color) => 3 - color;
export const COLOR_NAME = { 1: '白', 2: '黒' };

// 点の座標（x 列 0〜6・y 行 0〜6。y は上から）
const OFFSETS = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
export const COORDS = Array.from({ length: POINTS }, (_, pt) => {
    const ring = Math.floor(pt / 8);
    const [dx, dy] = OFFSETS[pt % 8];
    const e = 3 - ring;
    return [3 + dx * e, 3 + dy * e];
});

export const ptName = (pt) => `${'abcdefg'[COORDS[pt][0]]}${7 - COORDS[pt][1]}`;
export const ptOf = (name) => COORDS.findIndex(([x, y]) => `${'abcdefg'[x]}${7 - y}` === name);

// 隣り合う点：同じ正方形の上の前後の点と、辺の真ん中（j が奇数）の正方形どうしのつながり
export const NEIGHBORS = Array.from({ length: POINTS }, (_, pt) => {
    const ring = Math.floor(pt / 8);
    const j = pt % 8;
    const list = [ring * 8 + (j + 1) % 8, ring * 8 + (j + 7) % 8];
    if (j % 2 === 1) {
        if (ring > 0) list.push(pt - 8);
        if (ring < 2) list.push(pt + 8);
    }
    return list;
});

// ミルになる3点の組（16本）：各正方形の4辺（12本）と、辺の真ん中どうしを結ぶ4本
export const MILLS = [];
for (let ring = 0; ring < 3; ring++) {
    const base = ring * 8;
    for (const start of [0, 2, 4, 6]) MILLS.push([base + start, base + start + 1, base + (start + 2) % 8]);
}
for (const j of [1, 3, 5, 7]) MILLS.push([j, 8 + j, 16 + j]);
export const MILLS_AT = Array.from({ length: POINTS }, (_, pt) => MILLS.filter(m => m.includes(pt)));

// その点の駒が、そろっているミルの中にあるか
export const inMill = (board, pt) => {
    const color = board[pt];
    return color !== EMPTY && MILLS_AT[pt].some(m => m.every(q => board[q] === color));
};

// color の駒を from から to へ動かす（from が null なら、手持ちから置く）と、to でミルができるか（盤は変えない）
export function closesMill(board, to, color, from = null) {
    return MILLS_AT[to].some(m => m.every(q => q === to || (q !== from && board[q] === color)));
}

// そろっているミル（色と3点の組）
export const formedMills = (board) => MILLS
    .filter(m => board[m[0]] !== EMPTY && m.every(q => board[q] === board[m[0]]))
    .map(m => ({ color: board[m[0]], pts: [...m] }));

export const countOn = (board, color) => board.reduce((n, s) => n + (s === color ? 1 : 0), 0);

// 駒が盤に3つで、手持ちがなければ、どこへでも飛べる
export const isFlying = (board, hand, color) => hand === 0 && countOn(board, color) === 3;

export const emptyPoints = (board) => board.reduce((list, s, pt) => (s === EMPTY ? [...list, pt] : list), []);

// 動かせる手（from → to）。飛べるなら空き点のすべて
export function moveList(board, color, flying) {
    const list = [];
    board.forEach((s, from) => {
        if (s !== color) return;
        const targets = flying ? emptyPoints(board) : NEIGHBORS[from].filter(q => board[q] === EMPTY);
        targets.forEach(to => list.push({ from, to }));
    });
    return list;
}

// 取れる駒：ミルの外の駒。相手の駒がすべてミルの中なら、どれでも取れる
export function removableFor(board, victim) {
    const all = [];
    board.forEach((s, pt) => { if (s === victim) all.push(pt); });
    const free = all.filter(pt => !inMill(board, pt));
    return free.length ? free : all;
}

export const initialBoard = () => Array(POINTS).fill(EMPTY);
