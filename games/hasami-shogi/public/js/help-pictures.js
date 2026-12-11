/**
 * 遊び方の図：盤と同じ部品（board-svg.js のマス・art.js の駒）で、盤の一部分の場面を描く
 * 動ける先・取れる駒は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('move')} の形で入れる（docs/help-pictures.md）
 *   場面：start / move / capture / safe / corner
 */

import { N, cellOf, destinationsFrom, capturesOf, boardAfter, startBoard } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const SCALE = 24;   // 図のマスの大きさ（1マスあたりの px）
const PAIR = 20;    // 前後を並べる図のマスの大きさ

// 駒の [行, 列] の並びから盤を作る
const boardOf = (first = [], second = []) => {
    const board = Array(N * N).fill(0);
    first.forEach(([r, c]) => { board[cellOf(r, c)] = 1; });
    second.forEach(([r, c]) => { board[cellOf(r, c)] = 2; });
    return board;
};
const sq = ([r, c]) => cellOf(r, c);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (side, text) => `<span class="pic-who">${pieceSvg(side)}${text}</span>`;
// from の駒の動き先（Map：マス → 取れる駒の数）
const targetsOf = (board, from) => new Map(destinationsFrom(board, from).map(to => [to, capturesOf(board, from, to).length]));
// 手を動かした後の盤と、取れた駒
const played = (board, from, to) => {
    const { board: after, taken } = boardAfter(board, from, to);
    return { after, taken };
};

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 216, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(1, '先手')}は下の段に、${who(2, '後手')}は上の段に、9枚ずつ`,
        '先手が先に動かす'
    ])}</div>`,

    // 動き：縦横にいくらでも。飛び越えない
    move: () => {
        const board = boardOf([[4, 3], [1, 6]], [[4, 7]]);
        return `<div class="pic">${panel(view(board, { rows: [0, 6], cols: [0, 8], targets: targetsOf(board, sq([4, 3])), label: '駒の動き' }))}${caption([
            '駒は<b>縦か横</b>に、空いているマスをいくらでも進める',
            '点がついたマスが、動ける先',
            '駒は<b>飛び越えられない</b>'
        ])}</div>`;
    },

    // 取る：2つの駒で挟む（続いた駒はまとめて）
    capture: () => {
        const before = boardOf([[5, 0], [3, 4]], [[3, 1], [3, 2], [3, 3]]);
        const options = { rows: [1, 5], cols: [0, 5], scale: PAIR };
        const { after, taken } = played(before, sq([5, 0]), sq([3, 0]));
        return `<div class="pic">${panel(`${view(before, { ...options, targets: new Map([[sq([3, 0]), taken.length]]), selected: sq([5, 0]) })}${arrow}${view(after, { ...options, last: { from: sq([5, 0]), to: sq([3, 0]), captured: taken } })}`)}${caption([
            `${who(1, '先手')}が動いて、${who(2, '後手')}の駒を縦か横の一直線に<b>挟む</b>と取れる`,
            `続けて並んだ駒は、まとめて取れる（ここでは${taken.length}枚）`
        ])}</div>`;
    },

    // 自分から挟まれる場所に入っても取られない
    safe: () => {
        const before = boardOf([[5, 2]], [[3, 1], [3, 3]]);
        const { after } = played(before, sq([5, 2]), sq([3, 2]));
        const options = { rows: [2, 5], cols: [0, 4], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: new Map([[sq([3, 2]), 0]]), selected: sq([5, 2]) })}${arrow}${view(after, { ...options, put: [sq([3, 2])], last: { from: sq([5, 2]), to: sq([3, 2]), captured: [] } })}`)}${caption([
            `${who(1, '先手')}が、${who(2, '後手')}の2枚の間に入っても、<b>取られない</b>`,
            '取れるのは、駒を動かした側だけ'
        ])}</div>`;
    },

    // 角の駒：隣の2マスをふさぐと取れる
    corner: () => {
        const before = boardOf([[0, 1], [3, 0]], [[0, 0]]);
        const { after, taken } = played(before, sq([3, 0]), sq([1, 0]));
        const options = { rows: [0, 4], cols: [0, 3], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: new Map([[sq([1, 0]), taken.length]]), selected: sq([3, 0]) })}${arrow}${view(after, { ...options, last: { from: sq([3, 0]), to: sq([1, 0]), captured: taken } })}`)}${caption([
            `角の${who(2, '駒')}は、<b>隣の2マス</b>が両方とも${who(1, '相手の駒')}になると取られる`,
            '最後の1マスを埋める手で取れる'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
