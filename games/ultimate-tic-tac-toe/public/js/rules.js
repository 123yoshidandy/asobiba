/**
 * 盤と、三目の判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は、3×3 の小盤（こばん）が 3×3 で並んだ大盤。マスの番号 sq = 小盤の番号 * 9 + 小盤の中の位置（どちらも 0〜8、左上から右へ、上から下へ）
 *   位置：0 左上・1 上・2 右上・3 左・4 中央・5 右・6 左下・7 下・8 右下
 * 印：0 空き／1 朱（×。先手）／2 藍（○。後手）
 * 小盤の持ち主 owners[b]：0 まだ決まらない／1 朱が取った／2 藍が取った／3 引き分け（三目がないまま埋まった。どちらの取り分でもない）
 * 送り先：打った位置 c は、次の人が打つ小盤の番号。その小盤がもう決まっていれば、決まっていない小盤のどこにでも置ける（-1）
 *
 * 決まり（rule。省くと、ふつう）
 *   'open'：どこにでも打てる番では、取った小盤の空きマスにも置ける（持ち主は最初に取った人のまま）。
 *     取った小盤へ送られても、そこに限らない（限ると、先手が必ず勝てる手順があるため）
 *   'heavy'：三目が出ないまま終わったら、取った小盤の数（真ん中の小盤は2枚分）の多いほうの勝ち
 */

export const BOARDS = 9;
export const CELLS = 81;
export const EMPTY = 0;
export const X = 1;
export const O = 2;
export const DRAW_BOARD = 3;
export const other = (mark) => 3 - mark;
export const markOf = (seat, xSeat = 0) => (seat === xSeat ? X : O);

export const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

export const boardOf = (sq) => Math.floor(sq / 9);
export const posOf = (sq) => sq % 9;
export const squareOf = (board, pos) => board * 9 + pos;

export const RULES = ['normal', 'open', 'heavy'];
export const CENTER_BOARD = 4;
export const normalizeRule = (rule) => (RULES.includes(rule) ? rule : 'normal');

// 小盤 b に、まだ置けるか
export const isPlayableBoard = (cells, owners, b, rule) => (rule === 'open'
    ? cells.slice(b * 9, b * 9 + 9).includes(EMPTY)
    : owners[b] === EMPTY);

// 真ん中を2枚分として数えた、取った小盤の数
export function weightedBoards(owners) {
    const count = { [X]: 0, [O]: 0 };
    owners.forEach((o, b) => { if (o === X || o === O) count[o] += b === CENTER_BOARD ? 2 : 1; });
    return count;
}

// 位置の呼び名（小盤の中の位置も、大盤の中の小盤の位置も同じ）
export const POS_NAME = ['左上', '上', '右上', '左', '中央', '右', '左下', '下', '右下'];
export const boardName = (b) => `${POS_NAME[b]}の小盤`;
export const coordName = (sq) => `${boardName(boardOf(sq))}の${POS_NAME[posOf(sq)]}`;

export const emptyCells = () => Array(CELLS).fill(EMPTY);
export const emptyOwners = () => Array(BOARDS).fill(EMPTY);

// 3つ並んだ印（9つの並びのどこかの1本が同じ印）。{ mark, line } か null。印は 1・2 だけを数える
export function lineWinner(marks) {
    for (const line of LINES) {
        const m = marks[line[0]];
        if ((m === X || m === O) && m === marks[line[1]] && m === marks[line[2]]) return { mark: m, line };
    }
    return null;
}

// 小盤 b の持ち主（cells から数える）
export function ownerOfBoard(cells, b) {
    const marks = cells.slice(b * 9, b * 9 + 9);
    const win = lineWinner(marks);
    if (win) return win.mark;
    return marks.every(m => m !== EMPTY) ? DRAW_BOARD : EMPTY;
}

export const computeOwners = (cells) => Array.from({ length: BOARDS }, (_, b) => ownerOfBoard(cells, b));

// 大盤の三目（取った小盤で3つ並んだ印）。{ mark, line（小盤の番号3つ） } か null
export const bigWinner = (owners) => lineWinner(owners);

// まだ決まっていない小盤が残っているか
export const hasOpenBoard = (owners) => owners.some(o => o === EMPTY);

// 直前に打ったマス lastSq から、次に打つ小盤。送り先が決まっている・最初の手なら -1（どの小盤でもよい）
export function forcedBoard(owners, lastSq) {
    if (lastSq === null || lastSq === undefined || lastSq < 0) return -1;
    const target = posOf(lastSq);
    return owners[target] === EMPTY ? target : -1;
}

export function legalMoves(cells, owners, forced, rule = 'normal') {
    const list = [];
    for (let b = 0; b < BOARDS; b++) {
        if ((rule !== 'open' && owners[b] !== EMPTY) || (forced >= 0 && b !== forced)) continue;
        for (let c = 0; c < 9; c++) if (cells[b * 9 + c] === EMPTY) list.push(b * 9 + c);
    }
    return list;
}

export function countMarks(cells) {
    let x = 0;
    let o = 0;
    cells.forEach(m => {
        if (m === X) x++;
        else if (m === O) o++;
    });
    return { x, o, empty: CELLS - x - o };
}

// 取った小盤の数
export function countBoards(owners) {
    const count = { x: 0, o: 0, draw: 0, open: 0 };
    owners.forEach(o => {
        if (o === X) count.x++;
        else if (o === O) count.o++;
        else if (o === DRAW_BOARD) count.draw++;
        else count.open++;
    });
    return count;
}

// 次に打つ印（朱の数と藍の数が同じなら朱）
export const markToMove = (cells) => {
    const { x, o } = countMarks(cells);
    return x === o ? X : O;
};
