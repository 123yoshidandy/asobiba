/**
 * 盤の形と、置き方・動ける先の判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は 6×6。マスは左上から右へ、下の段へ 0〜35。席0は下側（上へ進む）、席1は上側（下へ進む）
 * 初めは、手前の2段の中央4列（8マス）に、良いおばけ4個と悪いおばけ4個を好きに並べる
 * 出口は、相手側の2つの角。良いおばけが出口のマスにいれば、次の自分の番に外へ出せる
 */

export const SIDE = 6;
export const CELLS = 36;
export const EACH = 8;              // 1人の駒の数
export const GOODS = 4;             // 良いおばけの数（悪いおばけも同じ数）
export const GOOD = 'good';
export const BAD = 'bad';

export const rowOf = (cell) => Math.floor(cell / SIDE);
export const colOf = (cell) => cell % SIDE;
export const cellName = (cell) => `${colOf(cell) + 1}列${rowOf(cell) + 1}段`;

// 席ごとの初めの8マス。席1は、席0を180度回した並び（番号 i が、それぞれの席から見て同じ場所）
const ZONE = [25, 26, 27, 28, 31, 32, 33, 34];
export const zoneOf = (seat) => (seat === 0 ? [...ZONE] : ZONE.map(c => CELLS - 1 - c));

// 自分の良いおばけが外へ出られる角（相手側）
export const EXITS = [[0, 5], [30, 35]];
export const exitsOf = (seat) => EXITS[seat];

export const NEIGHBORS = Array.from({ length: CELLS }, (_, c) => {
    const list = [];
    if (rowOf(c) > 0) list.push(c - SIDE);
    if (colOf(c) > 0) list.push(c - 1);
    if (colOf(c) < SIDE - 1) list.push(c + 1);
    if (rowOf(c) < SIDE - 1) list.push(c + SIDE);
    return list;
});

export const distance = (a, b) => Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b));
export const exitDistance = (cell, seat) => Math.min(...EXITS[seat].map(e => distance(cell, e)));

// 良いおばけにする4個の番号（0〜7）か
export const isValidSetup = (good) => Array.isArray(good) && good.length === GOODS
    && good.every(i => Number.isInteger(i) && i >= 0 && i < EACH) && new Set(good).size === GOODS;

/**
 * seat の動かせる手。board：マス → 駒の id（空きは -1）、pieces：id → { seat, sq }
 * { from, to }。外へ出す手は、isGood(id) が真の駒が出口にいるときの { from, to: -1 }
 */
export function legalMoves(board, pieces, seat, isGood) {
    const list = [];
    for (let from = 0; from < CELLS; from++) {
        const id = board[from];
        if (id < 0 || pieces[id].seat !== seat) continue;
        if (EXITS[seat].includes(from) && isGood(id)) list.push({ from, to: -1 });
        for (const to of NEIGHBORS[from]) {
            const other = board[to];
            if (other < 0 || pieces[other].seat !== seat) list.push({ from, to });
        }
    }
    return list;
}
