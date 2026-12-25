/**
 * 遊び方の図：盤と同じ部品（board-svg.js のマス・art.js の駒）で、盤の一部分の場面を描く
 * 場面の盤は本物の盤（8×8）として組み、動ける先や勝ちは rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goal')} の形で入れる（docs/help-pictures.md）
 *   場面：goal / move / block / capture / back / win / size / swap
 */

import { ORANGE, VIOLET, cellOf, movesFrom, startBoard, winnerOf } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const N = 8;
const SCALE = 21;   // 図のマスの大きさ（1マスあたりの px）

// [行, 列] の並びから盤を作る
const boardOf = (oranges = [], violets = []) => {
    const board = Array(N * N).fill(0);
    oranges.forEach(([r, c]) => { board[cellOf(r, c, N)] = ORANGE; });
    violets.forEach(([r, c]) => { board[cellOf(r, c, N)] = VIOLET; });
    return board;
};
const sq = ([r, c]) => cellOf(r, c, N);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ n: N, board, scale: SCALE, className: 'pic-board', ...options });
const who = (color, text) => `<span class="pic-who">${pieceSvg(color)}${text}</span>`;
// from の駒の動ける先（Map：マス → 取るか）
const targetsOf = (board, color, from) => new Map(movesFrom(board, N, color, from).map(m => [m.to, m.capture]));

const SCENES = {
    // 盤全体：始めの並び
    goal: () => `<div class="pic">${panel(boardSvg({ n: N, board: startBoard(N), width: 200, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(ORANGE, '橙')}は下の2列から<b>上へ</b>`,
        `${who(VIOLET, '紫')}は上の2列から<b>下へ</b>`,
        '相手の端の列に、先に駒を届けた方が勝ち'
    ])}</div>`,

    // 動き：前と斜め前の3マス
    move: () => {
        const board = boardOf([[4, 3]]);
        return `<div class="pic">${panel(view(board, { rows: [2, 5], cols: [1, 5], targets: targetsOf(board, ORANGE, sq([4, 3])), label: '駒の動き' }))}${caption([
            '駒は、<b>前</b>か<b>斜め前</b>に1マス動ける',
            '点がついたマスが、動ける先',
            '後ろや横には動けない'
        ])}</div>`;
    },

    // 前に相手がいると、前には進めない（斜めの相手は取れる）
    block: () => {
        const board = boardOf([[4, 3]], [[3, 3], [3, 4]]);
        return `<div class="pic">${panel(view(board, { rows: [2, 5], cols: [1, 5], targets: targetsOf(board, ORANGE, sq([4, 3])), label: '前が塞がれた駒' }))}${caption([
            '真正面に相手がいると、前には<b>進めない</b>（前は取れない）',
            '赤い枠の斜め前の相手は<b>取れる</b>'
        ])}</div>`;
    },

    // 取る：斜め前の相手の駒を取って、その場所に入る
    capture: () => {
        const before = boardOf([[4, 3]], [[3, 4]]);
        const after = boardOf([[3, 4]], []);
        const options = { rows: [2, 5], cols: [1, 5] };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: targetsOf(before, ORANGE, sq([4, 3])), goal: [] })}${arrow}${view(after, { ...options, put: [sq([3, 4])] })}`)}${caption([
            '斜め前の相手の駒を<b>取る</b>と、その駒は盤から消え、取った駒がそのマスに入る'
        ])}</div>`;
    },

    // 後ろには戻れない：前へ進む手だけ
    back: () => {
        const board = boardOf([[3, 2], [4, 4]], [[2, 3]]);
        return `<div class="pic">${panel(view(board, { rows: [1, 5], cols: [1, 5], targets: new Map([...targetsOf(board, ORANGE, sq([3, 2])), ...targetsOf(board, ORANGE, sq([4, 4]))]), label: '前へ進む手だけ' }))}${caption([
            '動かせるのは<b>前向きの手だけ</b>。取られそうでも、後ろへ逃げることはできない',
            '攻めと守りは、駒の並びで考える'
        ])}</div>`;
    },

    // 勝ち：相手の最奥の列に届く
    win: () => {
        const board = boardOf([[0, 4], [1, 2]], [[0, 1], [1, 5], [0, 6]]);
        const result = winnerOf(board, N);
        return `<div class="pic">${panel(view(board, { rows: [0, 3], cols: [0, 7], win: result?.sq ?? -1, label: '最奥に届いた駒' }))}${caption([
            `${who(ORANGE, '橙')}の駒が、<b>上の端の列</b>に届いた`,
            '届いた瞬間に、橙の勝ち'
        ])}</div>`;
    },

    // 先後の入れ替え：盤はそのままで、色の持ち主が入れ替わる
    swap: () => {
        const board = startBoard(6);
        const move = movesFrom(board, 6, ORANGE, cellOf(4, 1, 6))[0];
        board[move.to] = ORANGE;
        board[move.from] = 0;
        return `<div class="pic">${panel(boardSvg({ n: 6, board, width: 130, className: 'pic-board', label: '1手目のあとの盤', last: move }))}${caption([
            `先手が${who(ORANGE, '橙')}で1手打った`,
            `後手は、打つかわりに<b>橙をもらう</b>こともできる。そのときは、元の先手が${who(VIOLET, '紫')}で打つ`
        ])}</div>`;
    },

    // 盤の大きさ：6×6 と 8×8
    size: () => `<div class="pic">${panel(`${boardSvg({ n: 6, board: startBoard(6), width: 110, className: 'pic-board', label: '6×6の盤' })}${boardSvg({ n: 8, board: startBoard(8), width: 130, className: 'pic-board', label: '8×8の盤' })}`)}${caption([
        '盤は<b>6×6</b>（短い勝負）と<b>8×8</b>（じっくり）から選べる',
        'どちらも、手前の2列に駒が並ぶ'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
