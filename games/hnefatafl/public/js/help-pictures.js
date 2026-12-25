/**
 * 遊び方の図：盤と同じ部品（board-svg.js のマス・art.js の駒）で、盤の一部分の場面を描く
 * 場面の盤は本物の盤（11×11）として組み、動ける先・取れる駒・王が取られるかは rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('move')} の形で入れる（docs/help-pictures.md）
 *   場面：start / move / capture / hostile / unarmed / king / win / size
 */

import { ATTACKER, DEFENDER, KING, cellOf, destinationsFrom, capturesOf, kingCaptured, kingSquare, startBoard } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const N = 11;
const SCALE = 21;   // 図のマスの大きさ（1マスあたりの px）
const PAIR = 17;    // 前後を並べる図のマスの大きさ

// 駒の [行, 列] の並びから盤を作る
const boardOf = (attackers = [], defenders = [], king = null) => {
    const board = Array(N * N).fill(0);
    attackers.forEach(([r, c]) => { board[cellOf(r, c, N)] = ATTACKER; });
    defenders.forEach(([r, c]) => { board[cellOf(r, c, N)] = DEFENDER; });
    if (king) board[cellOf(king[0], king[1], N)] = KING;
    return board;
};
const sq = ([r, c]) => cellOf(r, c, N);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ n: N, board, scale: SCALE, className: 'pic-board', ...options });
const who = (piece, text) => `<span class="pic-who">${pieceSvg(piece)}${text}</span>`;
// from の駒の動き先（Map：マス → 取れる駒の数）
const targetsOf = (board, from) => new Map(destinationsFrom(board, N, from).map(to => [to, capturesOf(board, N, from, to).length]));
// 手を動かした後の盤（取れる駒を除く）と、取れた駒
function played(board, from, to) {
    const taken = capturesOf(board, N, from, to);
    const after = [...board];
    after[to] = after[from];
    after[from] = 0;
    taken.forEach(s => { after[s] = 0; });
    return { after, taken };
}

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ n: N, board: startBoard(N), width: 210, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(KING, '王')}と${who(DEFENDER, '守り手')}は真ん中に`,
        `${who(ATTACKER, '攻め手')}は4つの辺の中ほどに`,
        '四隅の金の星が<b>角</b>、真ん中の十字が<b>玉座</b>'
    ])}</div>`,

    // 動き：縦横にいくらでも。飛び越えない
    move: () => {
        const board = boardOf([[4, 8], [1, 3]], [[4, 3]]);
        return `<div class="pic">${panel(view(board, { rows: [0, 7], cols: [0, 9], targets: targetsOf(board, sq([4, 3])), label: '駒の動き' }))}${caption([
            '駒は<b>縦か横</b>に、空いているマスをいくらでも進める',
            '点がついたマスが、動ける先',
            '駒は<b>飛び越えられない</b>'
        ])}</div>`;
    },

    // 取る：2つの駒で挟む
    capture: () => {
        const before = boardOf([[4, 2], [7, 4]], [[4, 3]]);
        const { after, taken } = played(before, sq([7, 4]), sq([4, 4]));
        const options = { rows: [2, 8], cols: [1, 5], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: new Map([[sq([4, 4]), 1]]), selected: sq([7, 4]) })}${arrow}${view(after, { ...options, last: { from: sq([7, 4]), to: sq([4, 4]), captured: taken } })}`)}${caption([
            `${who(ATTACKER, '攻め手')}が動いて、${who(DEFENDER, '守り手')}を縦か横から<b>挟む</b>と取れる`,
            '自分から挟まれる場所に入っても、取られない'
        ])}</div>`;
    },

    // 角は敵のマス
    hostile: () => {
        const before = boardOf([[0, 1]], [[3, 2]]);
        const { after, taken } = played(before, sq([3, 2]), sq([0, 2]));
        const options = { rows: [0, 4], cols: [0, 4], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: new Map([[sq([0, 2]), 1]]), selected: sq([3, 2]) })}${arrow}${view(after, { ...options, last: { from: sq([3, 2]), to: sq([0, 2]), captured: taken } })}`)}${caption([
            '<b>角</b>は、どちらの陣営にとっても敵のマス。角の隣の駒は、反対側に1つ置かれるだけで取られる',
            '<b>空の玉座</b>も同じ'
        ])}</div>`;
    },

    // 丸腰の王：王と守り手で挟んでも取れない
    unarmed: () => {
        const before = boardOf([[4, 3]], [[7, 4]], [4, 2]);
        const taken = capturesOf(before, N, sq([7, 4]), sq([4, 4]), true);
        const options = { rows: [2, 8], cols: [1, 5], scale: PAIR };
        return `<div class="pic">${panel(view(before, { ...options, targets: new Map([[sq([4, 4]), taken.length]]), selected: sq([7, 4]) }))}${caption([
            `<b>丸腰の王</b>の決まりでは、${who(KING, '王')}と${who(DEFENDER, '守り手')}で挟んでも、${who(ATTACKER, '攻め手')}は取れない`,
            '王が動いても、何も取れない'
        ])}</div>`;
    },

    // 王を取る：4方向を囲む
    king: () => {
        const before = boardOf([[2, 4], [3, 3], [3, 5], [7, 4]], [], [3, 4]);
        const { after } = played(before, sq([7, 4]), sq([4, 4]));
        const caught = kingCaptured(after, N, kingSquare(after), sq([4, 4]));
        const options = { rows: [1, 8], cols: [2, 6], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: new Map([[sq([4, 4]), 0]]), selected: sq([7, 4]) })}${arrow}${view(after, { ...options, win: caught ? sq([3, 4]) : -1 })}`)}${caption([
            `${who(KING, '王')}は、<b>上下左右の4か所すべて</b>を攻め手に囲まれると取られる`,
            '盤の端・角・空の玉座も、囲みの1つに数える'
        ])}</div>`;
    },

    // 勝ち：王が角に着く。二股はふさげない
    win: () => {
        const board = boardOf([[3, 2]], [], [0, 5]);
        const options = { rows: [0, 4], cols: [0, 10] };
        return `<div class="pic">${panel(view(board, { ...options, goal: [sq([0, 0]), sq([0, 10])], label: '二股の王' }))}${caption([
            `${who(KING, '王')}が辺の上に出て、<b>両側の角へ道が空く（二股）</b>と、攻め手は片方しかふさげない`,
            '王が角に着いたら、守り手の勝ち（点線の枠が、着ける角）'
        ])}</div>`;
    },

    // 盤の大きさ：7×7・9×9・11×11
    size: () => `<div class="pic">${panel(`${boardSvg({ n: 7, board: startBoard(7), width: 80, className: 'pic-board', label: '7×7の盤' })}${boardSvg({ n: 9, board: startBoard(9), width: 100, className: 'pic-board', label: '9×9の盤' })}${boardSvg({ n: 11, board: startBoard(11), width: 120, className: 'pic-board', label: '11×11の盤' })}`)}${caption([
        '盤は<b>11×11</b>（標準）・<b>9×9</b>（短め）・<b>7×7</b>（ブランドゥブ）から選べる',
        '攻め手と守り手は、7×7が8と4、9×9が16と8、11×11が24と12（王は別に1）'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
