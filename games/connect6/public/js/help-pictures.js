/**
 * 遊び方の図：盤と同じ部品（board-svg.js の盤・art.js の石）で、盤の一部分の場面を描く
 * ui.js の renderHelp の文字列に ${pic('start')} の形で入れる（docs/help-pictures.md）
 *   場面：start / two / six / five / four
 */

import { cellOf } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const N = 15;        // 図の盤は 15×15 の一部分
const SCALE = 22;    // 図のマスの大きさ（1マスあたりの px）
const SMALL = 15;    // 小さく並べる図のマスの大きさ

const sq = ([r, c]) => cellOf(r, c, N);
// 石の [行, 列] の並びから盤を作る
const boardOf = (first = [], second = []) => {
    const board = Array(N * N).fill(0);
    first.forEach(rc => { board[sq(rc)] = 1; });
    second.forEach(rc => { board[sq(rc)] = 2; });
    return board;
};
// [行, 列] の並びを、番号つき（Map：マス → 文字）にする
const numbered = (list, start = 1) => new Map(list.map((rc, i) => [sq(rc), String(i + start)]));

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ n: N, board, scale: SCALE, className: 'pic-board', ...options });
const who = (side, text) => `<span class="pic-who">${pieceSvg(side)}${text}</span>`;

const SCENES = {
    // 最初の1個：黒が盤の中央に1個だけ置く
    start: () => {
        const board = boardOf([[7, 7]]);
        return `<div class="pic">${panel(view(board, { rows: [4, 10], cols: [4, 10], numbers: numbered([[7, 7]]), label: '最初の1個' }))}${caption([
            `${who(1, '黒')}が先手。最初だけ、石を<b>1個</b>置く`,
            '盤の真ん中に置くのがふつう'
        ])}</div>`;
    },

    // 2個ずつ：白が2個 → 黒が2個（1手に2個、置いたら動かせない）
    two: () => {
        const opts = { rows: [4, 9], cols: [4, 9], scale: SMALL };
        const black = [[7, 7]];
        const white = [[6, 6], [8, 7]];
        const black2 = [[7, 6], [6, 8]];
        const b1 = view(boardOf(black), { ...opts });
        const b2 = view(boardOf(black, white), { ...opts, numbers: numbered(white), last: white.map(sq) });
        const b3 = view(boardOf([...black, ...black2], white), { ...opts, numbers: numbered(black2), last: black2.map(sq) });
        return `<div class="pic">${panel(`${b1}${arrow}${b2}${arrow}${b3}`)}${caption([
            `${who(2, '白')}は2個を置く（数字は置いた順）`,
            `そのあと${who(1, '黒')}も2個。以後、<b>交互に2個ずつ</b>`,
            '置いた石は動かせない'
        ])}</div>`;
    },

    // 勝ち：縦・横・斜めに6個
    six: () => {
        const row = [[7, 4], [7, 5], [7, 6], [7, 7], [7, 8], [7, 9]];
        const col = [[3, 7], [4, 7], [5, 7], [6, 7], [7, 7], [8, 7]];
        const diag = [[3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8]];
        const small = (stones, rows, cols, label) => boardSvg({ n: N, board: boardOf(stones), rows, cols, scale: 13, className: 'pic-board', win: stones.map(sq), label });
        return `<div class="pic">${panel(`${small(row, [6, 8], [3, 10], '横に6個')}${small(col, [2, 9], [6, 8], '縦に6個')}${small(diag, [2, 9], [2, 9], '斜めに6個')}`)}${caption([
            '縦・横・斜めのどれかに、自分の石を<b>6個</b>切れ目なく並べたら勝ち',
            '7個以上でもよい',
            '盤が全部埋まったら引き分け'
        ])}</div>`;
    },

    // 5個ではまだ：6個目が要る
    five: () => {
        const stones = [[7, 4], [7, 5], [7, 6], [7, 7], [7, 8]];
        const board = boardOf(stones, [[7, 3]]);
        return `<div class="pic">${panel(view(board, { rows: [6, 8], cols: [2, 10], scale: 20, mark: [sq([7, 9])], label: '5個並び' }))}${caption([
            `${who(1, '黒')}は5個。あと<b>1個</b>で6個（輪の場所）`,
            '5個ではまだ勝ちではない。左は白がふさいでいるので、右の1か所を白にふさがれると、この並びは終わる'
        ])}</div>`;
    },

    // 4個で両端が空き：次に2個置かれて6個。2個で両端をふさいで守る
    four: () => {
        const stones = [[7, 5], [7, 6], [7, 7], [7, 8]];
        const opts = { rows: [6, 8], cols: [2, 11], scale: 17 };
        const before = view(boardOf(stones), { ...opts, mark: [sq([7, 4]), sq([7, 9]), sq([7, 3]), sq([7, 10])] });
        const guard = [[7, 4], [7, 9]];
        const after = view(boardOf(stones, guard), { ...opts, numbers: numbered(guard), last: guard.map(sq) });
        return `<div class="pic">${panel(`${before}${arrow}${after}`)}${caption([
            `${who(1, '黒')}が4個並んで両端が空いていると、次に2個置かれて6個になる`,
            `${who(2, '白')}は、2個を使って<b>両端をふさいで</b>守る`,
            '相手の4個・5個を見逃さないのがコツ'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
