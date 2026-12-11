/**
 * 遊び方の図：盤と同じ部品（board-svg.js のマス・art.js の駒）で、盤の一部分の場面を描く
 * 動ける先・取れる駒は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('move')} の形で入れる（docs/help-pictures.md）
 *   場面：start / move / rank / river / jump / trap / den
 */

import { COLS, ROWS, cellOf, legalMoves, boardAfter, startBoard, makePiece, TYPES, ANIMAL_NAME, RAT, CAT, DOG, LEOPARD, TIGER, LION, ELEPHANT } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg, sideDot } from './art.js';

const SCALE = 24;   // 図のマスの大きさ（1マスあたりの px）
const PAIR = 20;    // 前後を並べる図のマスの大きさ

// 駒の [行, 列, 陣営, 種類] の並びから盤を作る
const boardOf = (list = []) => {
    const board = Array(COLS * ROWS).fill(0);
    list.forEach(([r, c, side, type]) => { board[cellOf(r, c)] = makePiece(side, type); });
    return board;
};
const sq = ([r, c]) => cellOf(r, c);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (side, text) => `<span class="pic-who">${sideDot(side)}${text}</span>`;
const animal = (side, type) => `<span class="pic-who">${pieceSvg(side, type)}${ANIMAL_NAME[type]}</span>`;
// from の駒の動き先（Map：マス → 取れる駒の種類。取らなければ 0）。side はその駒の陣営
const targetsOf = (board, side, from) => new Map(legalMoves(board, side).filter(m => m.from === from).map(m => [m.to, m.capture]));
// 手を動かした後の盤と、取れた駒
const played = (board, from, to) => boardAfter(board, from, to);

const SCENES = {
    // 盤全体：始めの並びと地形
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 168, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(1, '先手（青）')}は下、${who(2, '後手（赤）')}は上に8匹ずつ`,
        '真ん中の2つの青いマスが<b>川</b>',
        '両端の家の形が<b>巣</b>、そのまわりの3マスが<b>罠</b>',
        '先手が先に動かす'
    ])}</div>`,

    // 動き：縦横に1マス。川には入れない
    move: () => {
        const board = boardOf([[2, 2, 1, CAT]]);
        return `<div class="pic">${panel(view(board, { rows: [0, 4], cols: [0, 4], targets: targetsOf(board, 1, sq([2, 2])), selected: sq([2, 2]), label: '駒の動き' }))}${caption([
            `駒は<b>縦か横に1マス</b>。点がついたマスが動ける先`,
            `${animal(1, CAT)}は、川（青いマス）には入れない`
        ])}</div>`;
    },

    // 強さの順
    rank: () => {
        const order = [...TYPES].reverse();
        const row = order.map((t, i) => `<span class="pic-rank">${pieceSvg(1, t)}<small>${ANIMAL_NAME[t]}</small></span>${i < order.length - 1 ? '<span class="pic-gt" aria-hidden="true">&gt;</span>' : ''}`).join('');
        return `<div class="pic"><div class="pic-panel pic-ranks">${row}</div>${caption([
            '強い駒は、同じか弱い駒を取れる（右下の数が強さ）',
            `ただし${animal(1, RAT)}は<b>${animal(2, ELEPHANT)}を取れる</b>。${animal(2, ELEPHANT)}は${animal(1, RAT)}を取れない`
        ])}</div>`;
    },

    // 川：ネズミだけ入れる
    river: () => {
        const board = boardOf([[2, 1, 1, RAT], [2, 4, 1, DOG]]);
        const options = { rows: [1, 6], cols: [0, 5], scale: PAIR };
        return `<div class="pic">${panel(`${view(board, { ...options, targets: targetsOf(board, 1, sq([2, 1])), selected: sq([2, 1]), label: 'ネズミは川に入れる' })}${view(board, { ...options, targets: targetsOf(board, 1, sq([2, 4])), selected: sq([2, 4]), label: 'イヌは川に入れない' })}`)}${caption([
            `川に入れるのは${animal(1, RAT)}だけ（左）`,
            `${animal(1, DOG)}などは、川に入れない（右）`,
            '川の中のネズミは、陸の駒を取れず、陸の駒からも取られない'
        ])}</div>`;
    },

    // 跳び：ライオン・トラは川を跳び越える。川の中にネズミがいると跳べない
    jump: () => {
        const clear = boardOf([[3, 0, 1, LION], [1, 4, 2, TIGER]]);
        const blocked = boardOf([[3, 0, 1, LION], [3, 1, 2, RAT]]);
        const options = { rows: [1, 6], cols: [0, 6], scale: 18 };
        return `<div class="pic">${panel(`${view(clear, { ...options, targets: targetsOf(clear, 1, sq([3, 0])), selected: sq([3, 0]), label: 'ライオンの跳び' })}${view(blocked, { ...options, targets: targetsOf(blocked, 1, sq([3, 0])), selected: sq([3, 0]), danger: [sq([3, 1])], label: 'ネズミがいると跳べない' })}`)}${caption([
            `${animal(1, LION)}と${animal(1, TIGER)}は、川を<b>跳び越えて</b>向こう岸へ（縦3マス・横2マス分）`,
            '跳んだ先の相手の駒は取れる',
            `川の中に${animal(2, RAT)}がいると（右）、跳べない`
        ])}</div>`;
    },

    // 罠：相手の罠に入った駒は強さ 0
    trap: () => {
        const before = boardOf([[1, 3, 1, LEOPARD], [2, 3, 2, RAT]]);
        const options = { rows: [0, 3], cols: [1, 5], scale: PAIR };
        const to = sq([1, 3]);
        const { board: after } = played(before, sq([2, 3]), to);
        // 後手の罠（1,3）に入った先手のヒョウを、後手のネズミが取る
        return `<div class="pic">${panel(`${view(before, { ...options, targets: targetsOf(before, 2, sq([2, 3])), selected: sq([2, 3]) })}${arrow}${view(after, { ...options, last: { from: sq([2, 3]), to, captured: LEOPARD } })}`)}${caption([
            `${who(2, '赤')}の罠に入った${animal(1, LEOPARD)}は、強さが 0 になる`,
            `だから${animal(2, RAT)}にも取られる`,
            '自分の罠は、何も起きない'
        ])}</div>`;
    },

    // 巣：相手の巣に入れば勝ち
    den: () => {
        const before = boardOf([[1, 3, 1, DOG]]);
        const options = { rows: [0, 2], cols: [1, 5], scale: PAIR };
        const to = sq([0, 3]);
        const { board: after } = played(before, sq([1, 3]), to);
        return `<div class="pic">${panel(`${view(before, { ...options, targets: targetsOf(before, 1, sq([1, 3])), selected: sq([1, 3]) })}${arrow}${view(after, { ...options, put: [to], last: { from: sq([1, 3]), to, captured: 0 } })}`)}${caption([
            `${who(1, '青')}の駒が${who(2, '赤')}の巣に入ったら、<b>勝ち</b>`,
            '自分の巣には入れない'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
