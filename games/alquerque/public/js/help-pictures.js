/**
 * 遊び方の図：盤と同じ部品（board-svg.js の交点の盤・art.js の駒）で、盤の一部分の場面を描く
 * 動ける先・取れる駒は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('jump')} の形で入れる（docs/help-pictures.md）
 *   場面：start / step / jump / multi / must / stuck
 */

import { cellOf, startBoard, legalMoves, capturesFrom, stepsFrom, boardAfter } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const SCALE = 34;   // 図の点の間隔（px）
const PAIR = 30;    // 前後を並べる図の点の間隔

// 駒の [行, 列] の並びから盤を作る
const boardOf = (first = [], second = []) => {
    const board = Array(25).fill(0);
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
// 駒 from の進める先（Map：点 → 取りか）
const targetsOf = (board, from) => new Map(legalMoves(board, board[from]).filter(m => m.from === from).map(m => [m.path[1], m.capture > 0]));
const stepTargets = (board, from) => new Map(stepsFrom(board, from).map(m => [m.to, false]));

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 200, className: 'pic-board', label: '始めの並び' }))}${caption([
        `各12個。${who(1, '黒')}は下の2段と、真ん中の段の右の2つ。${who(2, '白')}は上の2段と、左の2つ`,
        '真ん中の点だけが空き。黒が先に動かす'
    ])}</div>`,

    // 動き：斜めの線があるのは、1つおきの点だけ
    step: () => {
        const even = boardOf([[2, 2]]);
        const odd = boardOf([[2, 1]]);
        const options = { rows: [1, 3], cols: [0, 4], scale: 22 };
        return `<div class="pic">${panel(`${view(even, { ...options, selected: sq([2, 2]), targets: stepTargets(even, sq([2, 2])), label: '斜めの線がある点' })}${view(odd, { ...options, selected: sq([2, 1]), targets: stepTargets(odd, sq([2, 1])), label: '斜めの線がない点' })}`)}${caption([
            '隣の空いた点へ1つ動く。向きは自由',
            '斜めの線があるのは、<b>1つおきの点</b>だけ（左は8方向、右は4方向）'
        ])}</div>`;
    },

    // 取り：隣の相手の駒を飛び越えて、すぐ向こうの空きへ
    jump: () => {
        const before = boardOf([[3, 1]], [[2, 2]]);
        const move = capturesFrom(before, sq([3, 1]))[0];
        const { board: after, taken } = boardAfter(before, move);
        const options = { rows: [1, 4], cols: [0, 3], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([3, 1]), targets: targetsOf(before, sq([3, 1])) })}${arrow}${view(after, { ...options, last: { path: move.path, captured: taken } })}`)}${caption([
            `${who(1, '黒')}が、線に沿って隣の${who(2, '白')}を飛び越え、すぐ向こうの空いた点に止まる`,
            '飛び越えた駒は取る。斜めの線の上でも飛べる'
        ])}</div>`;
    },

    // 続けて取る：飛べる間は止まれない。向きは変えてよい
    multi: () => {
        const before = boardOf([[4, 0]], [[3, 1], [2, 3]]);
        const move = capturesFrom(before, sq([4, 0]))[0];
        const { board: after, taken } = boardAfter(before, move);
        const options = { rows: [1, 4], cols: [0, 4], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([4, 0]), targets: targetsOf(before, sq([4, 0])) })}${arrow}${view(after, { ...options, last: { path: move.path, captured: taken } })}`)}${caption([
            '飛んだあと、同じ駒でさらに飛び越せるなら、続けて飛ぶ',
            '向きを変えてもよい（ここでは斜めのあと、横へ）。2個取れる'
        ])}</div>`;
    },

    // 取る義務：取れるときは、取る手だけ
    must: () => {
        const board = boardOf([[3, 2], [4, 4]], [[2, 2], [0, 0]]);
        const movers = new Set(legalMoves(board, 1).map(m => m.from));
        return `<div class="pic">${panel(view(board, { rows: [0, 4], cols: [0, 4], scale: 24, movable: movers, targets: targetsOf(board, sq([3, 2])), label: '取る義務' }))}${caption([
            `${who(1, '黒')}の番。${who(2, '白')}を取れるので、取る手しか指せない（右下の黒は、動かせない）`,
            'どの取りを選ぶか、何個取るかは自由'
        ])}</div>`;
    },

    // 動けなくなったら負け
    stuck: () => {
        const board = boardOf([[0, 1], [1, 0], [1, 1], [0, 2], [2, 0], [2, 2]], [[0, 0]]);
        return `<div class="pic">${panel(view(board, { rows: [0, 2], cols: [0, 3], danger: [sq([0, 0])], label: '動けない場面' }))}${caption([
            `${who(2, '白')}の番。隣はふさがれ、飛び越える先もない`,
            `動けない側が負け（ここでは${who(1, '黒')}の勝ち）。相手の駒を全部取っても勝ち`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
