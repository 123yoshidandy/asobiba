/**
 * 遊び方の図：盤と同じ部品（board-svg.js の格子・art.js の駒）で、盤の一部分の場面を描く
 * 動ける先は rules.js の関数で計算してから描く。ui.js の renderHelp の文字列に ${pic('start')} の形で入れる
 *   場面：start / palace / pawn / chariot / cannon / horse / elephant / facing
 */

import { CHO, HAN, KING, GUARD, ELEPHANT, HORSE, CHARIOT, CANNON, PAWN, CELLS, cellOf, piece, startBoard, pseudoMovesFrom } from './rules.js';
import { boardSvg } from './board-svg.js';

const SCALE = 21;

// [種類, 側, 行, 列] の並びから盤を作る
const boardOf = (list) => {
    const board = Array(CELLS).fill(0);
    list.forEach(([type, side, r, c]) => { board[cellOf(r, c)] = piece(type, side); });
    return board;
};
const targetsOf = (board, from) => new Map(pseudoMovesFrom(board, from, []).map(to => [to, Boolean(board[to])]));

const panel = (svg, rows) => `<div class="pic"><div class="pic-panel">${svg}</div><div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div></div>`;
// 駒 [種類, 側, 行, 列] の先頭の駒の動ける先を描く
const scene = (list, options, rows) => {
    const board = boardOf(list);
    const [, , r, c] = list[0];
    return panel(boardSvg({ board, scale: SCALE, targets: targetsOf(board, cellOf(r, c)), ...options }), rows);
};

const SCENES = {
    start: () => panel(boardSvg({ board: startBoard([0, 0]), width: 210, label: '始めの並びの例' }), ['楚（緑）が下、漢（朱）が上。楚が先手', '上下の<b>宮</b>には斜めの線がある', '馬と象の並びは選べる（図はその1つ）']),
    palace: () => scene([[GUARD, CHO, 8, 4]], { rows: [7, 9], cols: [2, 6], label: '士の動き' }, ['中心からは<b>8方向</b>。四隅からは中心へ斜めに進める', '王も同じ']),
    pawn: () => scene([[PAWN, CHO, 2, 3]], { rows: [0, 3], cols: [1, 5], label: '卒の宮の中の動き' }, ['前か横に1歩', '相手の宮では、線に沿って<b>斜め前</b>にも']),
    chariot: () => scene([[CHARIOT, CHO, 9, 3], [PAWN, HAN, 7, 3]], { rows: [6, 9], cols: [1, 7], label: '車の動き' }, ['縦横に何マスでも', '宮の中は<b>斜めの線</b>も進む']),
    cannon: () => scene([[CANNON, CHO, 7, 1], [PAWN, CHO, 7, 3], [HORSE, HAN, 7, 6], [CANNON, HAN, 5, 1], [PAWN, HAN, 3, 1]], { rows: [2, 7], cols: [0, 8], label: '砲の動き' }, ['右は、卒を台に跳んで<b>その先</b>へ。馬も取れる', '上は、台が<b>砲</b>なので跳べない']),
    horse: () => scene([[HORSE, CHO, 7, 4], [PAWN, CHO, 7, 3]], { rows: [4, 9], cols: [1, 7], label: '馬の動き' }, ['縦横1歩＋斜め1歩', '左の駒がじゃまで、<b>左へは行けない</b>']),
    elephant: () => scene([[ELEPHANT, CHO, 7, 4], [PAWN, HAN, 5, 3]], { rows: [3, 9], cols: [0, 8], label: '象の動き' }, ['縦横1歩＋斜め2歩', '<b>途中の2点</b>のどちらに駒があっても、その向きには行けない']),
    facing: () => panel(boardSvg({ board: boardOf([[KING, CHO, 8, 4], [KING, HAN, 1, 4]]), cols: [2, 6], scale: SCALE, label: '王の向かい合い' }), ['間に駒のないまま向かい合った形', '次の手番は、王を動かすなどで解くか、<b>受けて点で決める</b>'])
};

export const pic = (name) => SCENES[name]();
