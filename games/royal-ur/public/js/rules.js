/**
 * ロイヤル・ゲーム・オブ・ウルのルール（DOM に依存しない）
 *
 * 盤は3列×8マス。左右の列は自分だけの道（6マス。真ん中の2マス分は盤がない）、中の列（8マス）は共通の道
 * 駒の位置は、進んだマス数で表す：0 はまだ出していない、1〜4 は自分の列、5〜12 は中の列、13・14 は自分の列、15 は上がり
 * 花のマスは 4・8・14。花に止まると、もう一度振る。中の列の花（8）の上の駒は取られない
 */

export const PIECES_FULL = 7;
export const PIECES_SHORT = 4;
export const START = 0;
export const DONE = 15;
export const SHARED_FROM = 5;
export const SHARED_TO = 12;
export const ROSETTES = [4, 8, 14];
export const SAFE = 8;
export const DICE_COUNT = 4;

export const isShared = (pos) => pos >= SHARED_FROM && pos <= SHARED_TO;
export const isRosette = (pos) => ROSETTES.includes(pos);

export const createState = (pieces) => ({ pieces: [Array(pieces).fill(START), Array(pieces).fill(START)] });

export const doneCount = (state, seat) => state.pieces[seat].filter(p => p === DONE).length;
export const reserveCount = (state, seat) => state.pieces[seat].filter(p => p === START).length;
export const hasWon = (state, seat) => state.pieces[seat].every(p => p === DONE);

// 駒 1つが、roll の目で行けるか。行けなければ理由の文字列
export function blockedReason(state, seat, pos, roll) {
    if (roll === 0) return '0 の目では進めません';
    if (pos === DONE) return 'その駒は、もう上がっています';
    const to = pos + roll;
    if (to > DONE) return `上がるには、ぴったり${DONE - pos}が必要です`;
    if (to === DONE) return null;
    if (state.pieces[seat].includes(to)) return '行き先に、自分の駒があります';
    if (to === SAFE && state.pieces[1 - seat].includes(to)) return '中の花の上の駒は、取れません';
    return null;
}

// 動かせる手の一覧 [{ piece, from, to, capture }]。出していない駒は1つにまとめる
export function legalMoves(state, seat, roll) {
    const moves = [];
    let entered = false;
    state.pieces[seat].forEach((from, piece) => {
        if (from === START && entered) return;
        if (blockedReason(state, seat, from, roll)) return;
        if (from === START) entered = true;
        const to = from + roll;
        moves.push({ piece, from, to, capture: isShared(to) && state.pieces[1 - seat].includes(to) });
    });
    return moves;
}

// 駒を動かす（state を書き換える）。取った相手の駒の番号（なければ null）
export function applyMove(state, seat, piece, to) {
    state.pieces[seat][piece] = to;
    if (!isShared(to)) return null;
    const hit = state.pieces[1 - seat].indexOf(to);
    if (hit < 0) return null;
    state.pieces[1 - seat][hit] = START;
    return hit;
}
