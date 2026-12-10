/**
 * 遊び方の図：盤と同じ部品（board-svg.js の盤・女王・矢の絵）で、場面を描く
 * 場面の盤は本物の盤として組み、動き先・矢の届く先は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goal')} の形で入れる（docs/help-pictures.md）
 *   場面：goal / move / shoot / burn / end / tap
 */

import { RED, WHITE, ARROW, initialBoard, emptyBoard, cellOf, slideTargets, arrowTargets, movedBoard, played, hasMove, movableQueens } from './rules.js';
import { boardSvg } from './board-svg.js';
import { queenSvg, stuckSvg } from './art.js';

const SIZE_PX = 150;   // 図の盤の大きさ（px）
const N = 6;           // 図の小さな盤は 6×6

const sq = (r, c) => cellOf(r, c, N);
const boardOf = (reds = [], whites = [], arrows = []) => {
    const board = emptyBoard(N);
    reds.forEach(s => { board[s] = RED; });
    whites.forEach(s => { board[s] = WHITE; });
    arrows.forEach(s => { board[s] = ARROW; });
    return board;
};

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const step = (svg, note) => `<span class="pic-step">${svg}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, n, options) => boardSvg({ board, n, plain: true, width: SIZE_PX, className: 'pic-board', ...options });
const who = (color, text) => `<span class="pic-who">${queenSvg(color)}${text}</span>`;
const set = (list) => new Set(list);

// 動く場面：朱の女王が (3,1)。上に白の女王、右に矢があって、そこから先へは進めない
const MOVE_BOARD = boardOf([sq(3, 1)], [sq(0, 1), sq(5, 4)], [sq(3, 4), sq(1, 3)]);
// 撃つ場面：朱の女王を (3,1) から (3,3) へ動かし、そこから (0,3) へ矢を撃つ
const SHOOT_FROM = sq(3, 1);
const SHOOT_TO = sq(3, 3);
const SHOOT_BOARD = boardOf([SHOOT_FROM], [sq(0, 0), sq(5, 5)], [sq(1, 1)]);
// 矢がたまった場面
const BURN_ARROWS = [sq(0, 2), sq(1, 2), sq(2, 2), sq(2, 1), sq(2, 0), sq(3, 4), sq(4, 3), sq(4, 4), sq(5, 3)];
// 終わりの場面：白の女王がすべて、角でふさがれている
const END_ARROWS = [sq(0, 1), sq(1, 0), sq(1, 1), sq(0, 4), sq(1, 4), sq(1, 5), sq(4, 0), sq(4, 1), sq(5, 1), sq(4, 4), sq(4, 5), sq(5, 4)];
const END_WHITES = [sq(0, 0), sq(0, 5), sq(5, 0), sq(5, 5)];
const END_BOARD = boardOf([sq(2, 2), sq(2, 3), sq(3, 2), sq(3, 3)], END_WHITES, END_ARROWS);

const SCENES = {
    // 盤全体：女王が4つずつ
    goal: () => `<div class="pic">${panel(view(initialBoard(8), 8, { label: '8×8 の盤の最初の並び' }))}${caption([
        `${who(RED, '朱')}（先手）と${who(WHITE, '白')}が、女王を<b>4つずつ</b>持つ`,
        '女王を動かして、矢で盤をふさいでいく',
        '自分の番に<b>動かせる女王がなくなったら負け</b>'
    ])}</div>`,

    // 女王の動き：縦・横・斜めへ、飛び越さずに
    move: () => {
        const from = sq(3, 1);
        const targets = slideTargets(MOVE_BOARD, N, from);
        return `<div class="pic">${panel(view(MOVE_BOARD, N, { selected: from, targets: set(targets), label: '女王が動けるマス' }))}${caption([
            '<b>(1) 女王を動かす</b>：縦・横・斜めに、好きなだけ（金の点が動ける先）',
            '<b>ほかの駒や矢は飛び越せない</b>。ぶつかる手前まで',
            '動かさずに終えることは<b>できない</b>'
        ])}</div>`;
    },

    // 矢を撃つ：動いた先から
    shoot: () => {
        const moved = movedBoard(SHOOT_BOARD, SHOOT_FROM, SHOOT_TO);
        const shots = arrowTargets(SHOOT_BOARD, N, SHOOT_FROM, SHOOT_TO);
        const target = sq(0, 3);
        const done = played(SHOOT_BOARD, SHOOT_FROM, SHOOT_TO, target);
        return `<div class="pic">${panel(
            `${step(view(SHOOT_BOARD, N, { pending: { from: SHOOT_FROM, to: SHOOT_TO, color: RED }, shots: set(shots), label: '矢が届くマス' }), '動いた先から撃つ')}${arrow}${step(view(done, N, { last: { from: SHOOT_FROM, to: SHOOT_TO, arrow: target }, label: '矢が落ちた盤' }), '矢が落ちた')}`
        )}${caption([
            '<b>(2) 矢を撃つ</b>：動いた先から、縦・横・斜めに（赤い照準が撃てるマス）',
            '矢も、ほかの駒や矢を飛び越せない',
            '動く前のマスにも、撃ってよい'
        ])}</div>`;
    },

    // 矢のたまった盤
    burn: () => {
        const board = boardOf([sq(1, 0), sq(4, 5)], [sq(0, 4), sq(3, 1)], BURN_ARROWS);
        return `<div class="pic">${panel(view(board, N, { label: '矢のたまった盤' }))}${caption([
            `矢が落ちたマス（${stuckSvg()}）は、その後<b>ずっと通れず、止まれない</b>`,
            '手が進むほど盤が狭くなる',
            '自分が動ける広い場所を取り、相手を狭いところへ閉じ込める'
        ])}</div>`;
    },

    // 終わり：動かせる女王がない
    end: () => {
        const text = hasMove(END_BOARD, N, WHITE) ? '' : '1つも動けない';
        return `<div class="pic">${panel(view(END_BOARD, N, { label: '白の女王がすべて動けない盤' }))}${caption([
            `${who(WHITE, '白')}の4つの女王が、矢と盤の端でふさがれて、<b>${text}</b>`,
            `白の番にこうなったら、<b>${who(RED, '朱')}の勝ち</b>`,
            '引き分けはない'
        ])}</div>`;
    },

    // 操作：3回押す
    tap: () => {
        const from = SHOOT_FROM;
        const first = view(SHOOT_BOARD, N, { movable: set(movableQueens(SHOOT_BOARD, N, RED)), label: '動かせる女王' });
        const second = view(SHOOT_BOARD, N, { selected: from, targets: set(slideTargets(SHOOT_BOARD, N, from)), label: '動かす先' });
        const third = view(SHOOT_BOARD, N, { pending: { from, to: SHOOT_TO, color: RED }, shots: set(arrowTargets(SHOOT_BOARD, N, from, SHOOT_TO)), label: '矢を撃つ先' });
        return `<div class="pic">${panel(
            `${step(first, '① 女王を選ぶ')}${arrow}${step(second, '② 動かす先')}${arrow}${step(third, '③ 矢を撃つ')}`
        )}${caption([
            '動かせる女王は、輪で光る',
            '金の点（動かす先）→ 赤い照準（矢の先）の順に押す',
            '選び直すときは「ひとつ戻る」'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
