/**
 * 遊び方の図：盤と同じ部品（board-svg.js のマス・art.js の駒）で、盤の場面を描く
 * 動ける先・取れる駒は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('move')} の形で入れる（docs/help-pictures.md）
 *   場面：start / count / jump / capture / connect
 */

import { N, cellOf, destinationsFrom, boardAfter, startBoard } from './rules.js';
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
const targetsOf = (board, from) => new Map(destinationsFrom(board, from).map(to => [to, board[to] ? 1 : 0]));
// 手を動かした後の盤と、取れた駒
const played = (board, from, to) => {
    const { board: after, taken } = boardAfter(board, from, to);
    return { after, taken };
};

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 216, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(1, '黒')}は上と下の辺に、${who(2, '白')}は左と右の辺に、6個ずつ（角は空き）`,
        '黒（先手）が先に動かす'
    ])}</div>`,

    // 動き：進む距離は、その線の上の駒の数
    count: () => {
        const board = boardOf([[3, 3], [3, 1], [6, 3]], [[3, 6], [1, 5]]);
        const from = sq([3, 3]);
        return `<div class="pic">${panel(view(board, { targets: targetsOf(board, from), selected: from, label: '進む距離' }))}${caption([
            '駒は縦・横・斜めに、<b>その線の上にある駒の数</b>だけ進む（自分の駒も相手の駒も、動かす駒自身も数える）',
            'この黒は、横の線に3個あるので横へ3マス、縦の線には2個あるので縦へ2マス',
            '点がついたマスが、動ける先'
        ])}</div>`;
    },

    // 飛び越え：自分の駒は越えられる、相手の駒は越えられない
    jump: () => {
        const ok = boardOf([[4, 0], [4, 1]]);
        const ng = boardOf([[4, 0]], [[4, 1]]);
        const options = { rows: [3, 5], cols: [0, 3], scale: PAIR };
        return `<div class="pic">${panel(`${view(ok, { ...options, targets: new Map([[sq([4, 2]), 0]]), selected: sq([4, 0]) })}${arrow}${view(ng, { ...options, goal: [sq([4, 2])] })}`)}${caption([
            `${who(1, '自分の駒')}は<b>飛び越せる</b>（左：2マス進んで着地）`,
            `${who(2, '相手の駒')}は<b>飛び越せない</b>（右：進めない）`,
            '着地するマスに自分の駒があってもいけない'
        ])}</div>`;
    },

    // 取る：相手の駒のあるマスで止まれば取る
    capture: () => {
        const before = boardOf([[6, 1], [4, 3]], [[3, 4]]);
        const options = { rows: [2, 7], cols: [0, 6], scale: PAIR };
        const { after, taken } = played(before, sq([6, 1]), sq([3, 4]));
        return `<div class="pic">${panel(`${view(before, { ...options, targets: new Map([[sq([3, 4]), 1]]), selected: sq([6, 1]) })}${arrow}${view(after, { ...options, last: { from: sq([6, 1]), to: sq([3, 4]), captured: taken } })}`)}${caption([
            `${who(2, '相手の駒')}のいるマスでぴったり止まると、<b>取れる</b>`,
            '取った駒は盤から外れる（この線には3個あるので3マス進める）'
        ])}</div>`;
    },

    // 勝ち：全部の駒が1つにつながる
    connect: () => {
        const first = [[3, 2], [3, 3], [4, 4], [5, 4], [5, 6]];
        const second = [[1, 1], [6, 6], [2, 6]];
        const before = boardOf(first, second);
        const { after } = played(before, sq([5, 6]), sq([4, 5]));
        const options = { rows: [1, 6], cols: [1, 6], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: new Map([[sq([4, 5]), 0]]), selected: sq([5, 6]) })}${arrow}${view(after, { ...options, last: { from: sq([5, 6]), to: sq([4, 5]), captured: [] } })}`)}${caption([
            `${who(1, '黒')}の駒が<b>すべて1つにつながる</b>（縦・横・斜めに隣り合えばつながる）と勝ち`,
            '同じ色の隣り合う駒は線で結んで見せる'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
