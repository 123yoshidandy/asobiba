/**
 * 遊び方の図：盤と同じ部品（board-svg.js のマス・art.js の石）で、盤の一部分の場面を描く
 * 動ける先・取れる石は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('jump')} の形で入れる（docs/help-pictures.md）
 *   場面：start / open / jump / multi / stuck
 */

import { cellOf, startBoard, movesFrom, boardAfter, openingRemovals, replyRemovals } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const N = 6;        // 図の盤は 6×6
const SCALE = 24;   // 図のマスの大きさ（1マスあたりの px）
const PAIR = 20;    // 前後を並べる図のマスの大きさ

// 石の [行, 列] の並びから盤を作る
const boardOf = (first = [], second = []) => {
    const board = Array(N * N).fill(0);
    first.forEach(([r, c]) => { board[cellOf(r, c, N)] = 1; });
    second.forEach(([r, c]) => { board[cellOf(r, c, N)] = 2; });
    return board;
};
const sq = ([r, c]) => cellOf(r, c, N);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ n: N, board, scale: SCALE, className: 'pic-board', ...options });
const who = (side, text) => `<span class="pic-who">${pieceSvg(side)}${text}</span>`;
// from の石の飛べる先（Map：マス → 飛び越える石の数）
const targetsOf = (board, from) => new Map(movesFrom(board, from, N).map(m => [m.to, m.capture]));

const SCENES = {
    // 盤全体：始めの並び（市松）
    start: () => `<div class="pic">${panel(boardSvg({ n: N, board: startBoard(N), width: 216, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(1, '黒')}と${who(2, '白')}を、互い違いに敷き詰める`,
        '左上の角は黒。黒が先に動かす'
    ])}</div>`,

    // 最初の2手：黒が取り除ける石 → 白が隣の石を取り除く
    open: () => {
        const start = startBoard(N);
        const gap = sq([2, 2]);
        const opened = [...start];
        opened[gap] = 0;
        const replies = replyRemovals(opened, gap, N);
        const after = [...opened];
        after[replies[0]] = 0;
        return `<div class="pic">${panel(`${boardSvg({ n: N, board: start, width: 132, className: 'pic-board', removable: new Set(openingRemovals(N)), label: '黒が取り除ける石' })}${arrow}${boardSvg({ n: N, board: opened, width: 132, className: 'pic-board', removable: new Set(replies), last: { removed: gap }, label: '白が取り除ける石' })}${arrow}${boardSvg({ n: N, board: after, width: 132, className: 'pic-board', last: { removed: replies[0] }, label: '取り除いたあと' })}`)}${caption([
            `1. ${who(1, '黒')}が、真ん中か角の石を1つ取る（輪の付いた4つから）`,
            `2. ${who(2, '白')}が、空いたマスの隣の石を1つ取る`,
            '3. 黒から、石を飛ばして動く'
        ])}</div>`;
    },

    // 動き：隣の相手の石を飛び越えて、向こうの空きマスへ（飛び越えた石は取る）
    jump: () => {
        const before = boardOf([[2, 0], [3, 3]], [[2, 1], [3, 2], [1, 2]]);
        const move = movesFrom(before, sq([2, 0]), N)[0];
        const { board: after, taken } = boardAfter(before, move);
        const options = { rows: [1, 3], cols: [0, 4], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: targetsOf(before, sq([2, 0])), selected: sq([2, 0]) })}${arrow}${view(after, { ...options, last: { from: move.from, to: move.to, captured: taken } })}`)}${caption([
            `${who(1, '黒')}の石が、隣の${who(2, '白')}の石を<b>縦か横に飛び越え</b>て、向こうの空きマスに止まる`,
            '飛び越えた石は取る'
        ])}</div>`;
    },

    // 続けて飛ぶ：同じ向きに何個でも（途中で止まってもよい）
    multi: () => {
        const before = boardOf([[2, 0]], [[2, 1], [2, 3], [0, 3]]);
        const moves = movesFrom(before, sq([2, 0]), N);
        const far = moves[moves.length - 1];
        const { board: after, taken } = boardAfter(before, far);
        const options = { rows: [1, 3], cols: [0, 5], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, targets: targetsOf(before, sq([2, 0])), selected: sq([2, 0]) })}${arrow}${view(after, { ...options, last: { from: far.from, to: far.to, captured: taken } })}`)}${caption([
            '<b>同じ向き</b>なら、続けて飛べる（ここでは2個）',
            '1個で止まってもよい。点の数字は、飛び越える石の数',
            '途中で向きは変えられない'
        ])}</div>`;
    },

    // 動けなくなったら負け
    stuck: () => {
        const board = boardOf([[1, 1]], [[1, 0], [1, 2]]);
        return `<div class="pic">${panel(view(board, { rows: [0, 2], cols: [0, 3], danger: [sq([1, 0]), sq([1, 2])], label: '動けない場面' }))}${caption([
            `${who(2, '白')}の番。どの石も飛び越えられる相手の石がない`,
            `飛べる石がない側が負け（ここでは${who(1, '黒')}の勝ち）`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
