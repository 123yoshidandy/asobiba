/**
 * 盤の形と、動ける先の判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は星形：外周の8点（カペ。0〜7）が輪になっていて、中央に1点（プトゥ。8）がある
 * 外周の点は、画面の上の左から時計回りに 0〜7（上半分が 0〜3、下半分が 4〜7）。隣は前後の点と、中央
 * 駒：0 なし／1 白（先手）／2 黒（後手）。先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 最初の並び：白が外周の 0〜3、黒が 4〜7。中央は空き
 * 動かし方：自分の駒を1つ、隣の空き点へ動かす
 *   - 外周の駒は、外周の隣（前後）の空き点へ動かせる
 *   - 外周の駒が中央（空いているとき）へ入れるのは、その駒の外周の隣のどちらかが相手の駒のときだけ
 *   - 中央の駒は、外周の空き点ならどこへでも動かせる
 * 自分の番で動かせなければ負け
 */

export const RING = 8;              // 外周の点の数
export const CENTER = 8;            // 中央の点の番号
export const CELLS = 9;
export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export const PIECES = 4;            // 各自の駒の数
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? WHITE : BLACK);
export const other = (color) => 3 - color;
export const COLOR_NAME = { 1: '白', 2: '黒' };

// 外周の隣（前・次）
export const ringNext = (pt) => (pt + 1) % RING;
export const ringPrev = (pt) => (pt + RING - 1) % RING;

// 点の名前：外周は 1〜8（上の左から時計回り）、中央は「中」
export const ptName = (pt) => (pt === CENTER ? '中' : String(pt + 1));
export const ptOf = (name) => (name === '中' ? CENTER : Number(name) - 1);

// 画面での点の位置（盤の幅・高さに対する %）。外周は半径 R の円の上に8等分（上の辺が水平な八角形）
export const RADIUS = 36;
export const POSITIONS = Array.from({ length: CELLS }, (_, pt) => {
    if (pt === CENTER) return { x: 50, y: 50 };
    const angle = (-180 + 22.5 + 45 * pt) * Math.PI / 180;
    return { x: +(50 + RADIUS * Math.cos(angle)).toFixed(3), y: +(50 + RADIUS * Math.sin(angle)).toFixed(3) };
});

export const initialBoard = () => {
    const board = Array(CELLS).fill(EMPTY);
    for (let pt = 0; pt < RING; pt++) board[pt] = pt < PIECES ? WHITE : BLACK;
    return board;
};

// 外周の点 pt にある駒が、中央へ入れるか（隣のどちらかが color の相手の駒）
export const mayEnterCenter = (board, pt, color) => {
    const foe = other(color);
    return board[ringPrev(pt)] === foe || board[ringNext(pt)] === foe;
};

// 動かせる手（from → to）
export function moveList(board, color) {
    const list = [];
    for (let from = 0; from < CELLS; from++) {
        if (board[from] !== color) continue;
        if (from === CENTER) {
            for (let to = 0; to < RING; to++) if (board[to] === EMPTY) list.push({ from, to });
            continue;
        }
        for (const to of [ringPrev(from), ringNext(from)]) if (board[to] === EMPTY) list.push({ from, to });
        if (board[CENTER] === EMPTY && mayEnterCenter(board, from, color)) list.push({ from, to: CENTER });
    }
    return list;
}

// この手が合法か
export const isLegalMove = (board, color, from, to) => moveList(board, color).some(m => m.from === from && m.to === to);

export const countOn = (board, color) => board.reduce((n, s) => n + (s === color ? 1 : 0), 0);
