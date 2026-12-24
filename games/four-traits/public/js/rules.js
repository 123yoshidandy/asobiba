/**
 * 駒の特徴と、そろったかの判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 駒は 0〜15 の16個。4つの特徴を1ビットずつ持つ（色・高さ・形・穴。どれも2通り）ので、16個はすべて違う
 * 盤は 4×4 の16マス。番号は左上から右へ、下の段へ 0〜15。空きは -1
 */

export const SIDE = 4;
export const CELLS = 16;
export const PIECES = 16;
export const ALL = 0xffff;          // 16個すべての駒の集合（ビット i が駒 i）
export const EMPTY = -1;

// 特徴。names は [ビットが0のとき, 1のとき]
export const TRAITS = [
    { key: 'color', label: '色', names: ['白', '紺'] },
    { key: 'height', label: '高さ', names: ['低い', '高い'] },
    { key: 'shape', label: '形', names: ['丸', '四角'] },
    { key: 'hole', label: '穴', names: ['穴なし', '穴あり'] }
];
export const traitOf = (piece, i) => (piece >> i) & 1;
export const pieceName = (piece) => TRAITS.map((t, i) => t.names[traitOf(piece, i)]).join('・');

export const cellName = (cell) => `${cell % SIDE + 1}列${Math.floor(cell / SIDE) + 1}段`;

// 勝ちになる4マスの組：縦4・横4・斜め2
export const LINES = [
    [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15],
    [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15],
    [0, 5, 10, 15], [3, 6, 9, 12]
];
// 2×2 の四角（選んだときだけ勝ちになる）
export const SQUARES = [0, 1, 2, 4, 5, 6, 8, 9, 10].map(c => [c, c + 1, c + SIDE, c + SIDE + 1]);
const GROUPS = { false: LINES, true: [...LINES, ...SQUARES] };
export const groupsOf = (square) => GROUPS[!!square];

export const initialBoard = () => Array(CELLS).fill(EMPTY);

// 4個に共通する特徴の番号の一覧（共通がなければ空）
export function sharedTraits(pieces) {
    return TRAITS.map((_, i) => i).filter(i => pieces.every(p => traitOf(p, i) === traitOf(pieces[0], i)));
}

// cell を含む組のうち、そろったもの（{ cells, traits }。なければ null）
export function winningGroup(board, cell, square = false) {
    for (const cells of groupsOf(square)) {
        if (!cells.includes(cell) || cells.some(c => board[c] < 0)) continue;
        const traits = sharedTraits(cells.map(c => board[c]));
        if (traits.length) return { cells: [...cells], traits };
    }
    return null;
}

// piece を置くと勝ちになる空きマス
export function winningCells(board, piece, square = false) {
    const list = [];
    for (let cell = 0; cell < CELLS; cell++) {
        if (board[cell] >= 0) continue;
        board[cell] = piece;
        if (winningGroup(board, cell, square)) list.push(cell);
        board[cell] = EMPTY;
    }
    return list;
}

export const emptyCells = (board) => board.map((p, c) => (p < 0 ? c : -1)).filter(c => c >= 0);

// 盤にも、渡された駒にもなっていない駒
export const unusedPieces = (board, hand = null) => {
    const used = new Set(board.filter(p => p >= 0));
    if (hand !== null) used.add(hand);
    return Array.from({ length: PIECES }, (_, p) => p).filter(p => !used.has(p));
};
