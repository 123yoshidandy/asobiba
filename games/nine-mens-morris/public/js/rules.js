/**
 * 盤の形と、ミル・動ける先の判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は入れ子の3つの正方形（外・中・内）の上の24点。点の番号は ring*8 + j
 *   ring：0 外・1 中・2 内
 *   j：正方形の左上から時計回りに 0 左上・1 上・2 右上・3 右・4 右下・5 下・6 左下・7 左
 * 点の名前は、列 a〜g（左から）と行 1〜7（下から）。外の左上が a7、中心（盤にはない）が d4
 * 駒：0 なし／1 白（先手）／2 黒（後手）。先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 駒の数（men：9 が既定。6・12）で、使う点・線・ミルが変わる（morrisOf）。点の番号と名前は、どれも同じ
 *   6：外と内の2つの正方形（16点）。辺の真ん中どうしは線でつながるが、2点なのでミルにはならない。飛ぶ決まりはない
 *   10（ラスカー・モリス）：盤は 9 と同じ。手持ちがある間も、置くか動かすかを選べる（early）
 *   12：24点に、角どうしを結ぶ斜めの線を4本足す（斜めもミルになる）
 * 判定の関数の最後の引数 v は morrisOf の値（省略すると 9）。NEIGHBORS・MILLS・PIECES は 9 のもの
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

export const MEN = [6, 9, 10, 12];
export const normalizeMen = (men) => (MEN.includes(Number(men)) ? Number(men) : PIECES);

const ALL = Array.from({ length: POINTS }, (_, pt) => pt);
const buildMorris = (men, points, neighbors, mills, flying) => ({
    men, points, neighbors, mills, flying,
    millsAt: ALL.map(pt => mills.filter(m => m.includes(pt)))
});

const SIX_POINTS = ALL.filter(pt => pt < 8 || pt >= 16);
const sixNeighbors = ALL.map(pt => {
    if (pt >= 8 && pt < 16) return [];
    const ring = Math.floor(pt / 8);
    const j = pt % 8;
    const list = [ring * 8 + (j + 1) % 8, ring * 8 + (j + 7) % 8];
    if (j % 2 === 1) list.push(ring === 0 ? pt + 16 : pt - 16);
    return list;
});
const sixMills = [0, 16].flatMap(base => [0, 2, 4, 6].map(start => [base + start, base + start + 1, base + (start + 2) % 8]));

const twelveNeighbors = ALL.map(pt => {
    const ring = Math.floor(pt / 8);
    const list = [...NEIGHBORS[pt]];
    if (pt % 2 === 0) {
        if (ring > 0) list.push(pt - 8);
        if (ring < 2) list.push(pt + 8);
    }
    return list;
});
const twelveMills = [...MILLS, ...[0, 2, 4, 6].map(j => [j, 8 + j, 16 + j])];

const VARIANTS = {
    6: buildMorris(6, SIX_POINTS, sixNeighbors, sixMills, false),
    9: buildMorris(9, ALL, NEIGHBORS, MILLS, true),
    10: { ...buildMorris(10, ALL, NEIGHBORS, MILLS, true), early: true },
    12: buildMorris(12, ALL, twelveNeighbors, twelveMills, true)
};
export const morrisOf = (men) => VARIANTS[normalizeMen(men)];
const NINE = VARIANTS[9];

// その点の駒が、そろっているミルの中にあるか
export const inMill = (board, pt, v = NINE) => {
    const color = board[pt];
    return color !== EMPTY && v.millsAt[pt].some(m => m.every(q => board[q] === color));
};

// color の駒を from から to へ動かす（from が null なら、手持ちから置く）と、to でミルができるか（盤は変えない）
export function closesMill(board, to, color, from = null, v = NINE) {
    return v.millsAt[to].some(m => m.every(q => q === to || (q !== from && board[q] === color)));
}

// そろっているミル（色と3点の組）
export const formedMills = (board, v = NINE) => v.mills
    .filter(m => board[m[0]] !== EMPTY && m.every(q => board[q] === board[m[0]]))
    .map(m => ({ color: board[m[0]], pts: [...m] }));

export const countOn = (board, color) => board.reduce((n, s) => n + (s === color ? 1 : 0), 0);

// 駒が盤に3つで、手持ちがなければ、どこへでも飛べる
export const isFlying = (board, hand, color, v = NINE) => v.flying && hand === 0 && countOn(board, color) === 3;

export const emptyPoints = (board, v = NINE) => v.points.filter(pt => board[pt] === EMPTY);

// 動かせる手（from → to）。飛べるなら空き点のすべて
export function moveList(board, color, flying, v = NINE) {
    const list = [];
    board.forEach((s, from) => {
        if (s !== color) return;
        const targets = flying ? emptyPoints(board, v) : v.neighbors[from].filter(q => board[q] === EMPTY);
        targets.forEach(to => list.push({ from, to }));
    });
    return list;
}

// 取れる駒：ミルの外の駒。相手の駒がすべてミルの中なら、どれでも取れる
export function removableFor(board, victim, v = NINE) {
    const all = [];
    board.forEach((s, pt) => { if (s === victim) all.push(pt); });
    const free = all.filter(pt => !inMill(board, pt, v));
    return free.length ? free : all;
}

export const initialBoard = () => Array(POINTS).fill(EMPTY);
