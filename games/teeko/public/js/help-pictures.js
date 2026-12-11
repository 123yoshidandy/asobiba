/**
 * 遊び方の図：盤と同じ部品（木の盤・マス・駒・光るマス）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('line')} の形で入れる（docs/help-pictures.md）
 * 図の中身（勝ちの並び・動ける先・動かせるか）は、ゲームの判定（rules.js）から計算する
 *   場面：board / place / move / line / diagonal / square / notwin / draw
 */

import { miniBoard } from './art.js';
import { MAX_MOVE_TURNS } from './game.js';
import { ptOf, ptName, winningSet, moveList, CELLS, PIECES, WHITE, BLACK } from './rules.js';

// { 'a5': 1, ... } を { マスの番号: 色 } に直す
const at = (named) => Object.fromEntries(Object.entries(named).map(([name, value]) => [ptOf(name), value]));
const board = (named) => {
    const pieces = at(named);
    const cells = Array(CELLS).fill(0);
    Object.entries(pieces).forEach(([pt, color]) => { cells[pt] = color; });
    return { pieces, cells };
};
// 勝ちの並びがそろっていれば、金の線か枠を引く
const show = ({ pieces, cells }, marks = {}, { lit = true } = {}) => miniBoard({
    pieces,
    marks: at(marks),
    wins: lit ? [WHITE, BLACK].map(color => winningSet(cells, color)).filter(Boolean) : []
});

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 盤の見方
    board: () => `<div class="pic">${panel(show(board({ b4: WHITE, d4: BLACK, c3: WHITE, b2: BLACK, d2: WHITE, c1: BLACK }), {}, { lit: false }))}${caption([
        `5列×5行の<b>25マス</b>。駒は各自<b>${PIECES}個</b>（白と黒）`,
        '盤は、最初は空っぽ'
    ])}</div>`,

    // 置く：交互に1つずつ
    place: () => {
        const before = board({ b4: WHITE, d4: BLACK, c2: WHITE });
        const after = board({ b4: WHITE, d4: BLACK, c2: WHITE, e2: BLACK });
        return `<div class="pic">${panel(`${show(before)}${arrow}${show(after, { e2: 'put' })}`)}${caption([
            `最初は、交互に1つずつ、空いているマスへ置く（${PIECES}個ずつ）`,
            '置いている間は、駒を動かせない'
        ])}</div>`;
    },

    // 動かす：隣の8方向に1マス
    move: () => {
        const start = board({ c3: WHITE, a5: BLACK, e4: WHITE, d1: BLACK, a2: WHITE });
        const targets = moveList(start.cells, WHITE).filter(m => m.from === ptOf('c3')).map(m => m.to);
        const marks = Object.fromEntries(targets.map(pt => [ptName(pt), 'target']));
        const after = board({ d4: WHITE, a5: BLACK, e4: WHITE, d1: BLACK, a2: WHITE });
        return `<div class="pic">${panel(`${show(start, { c3: 'from', ...marks }, { lit: false })}${arrow}${show(after, { d4: 'put' }, { lit: false })}`)}${caption([
            '全部置いたら、交互に駒を1つ、<b>隣のマスへ1つ</b>動かす',
            '<b>ななめもよい</b>。行き先は空いているマスだけ（光るマス）'
        ])}</div>`;
    },

    // 勝ち：一直線
    line: () => {
        const start = board({ a3: WHITE, b3: WHITE, c3: WHITE, d4: WHITE, a1: BLACK, e5: BLACK, c1: BLACK, e2: BLACK });
        const after = board({ a3: WHITE, b3: WHITE, c3: WHITE, d3: WHITE, a1: BLACK, e5: BLACK, c1: BLACK, e2: BLACK });
        return `<div class="pic">${panel(`${show(start, { d4: 'from', d3: 'target' }, { lit: false })}${arrow}${show(after, { d3: 'put' })}`)}${caption([
            '自分の4個が、<b>縦か横の一直線</b>に並んだら勝ち',
            '4つは、切れ目なく並ぶこと'
        ])}</div>`;
    },

    // 勝ち：ななめ
    diagonal: () => {
        const start = board({ a5: WHITE, b4: WHITE, c3: WHITE, e3: WHITE, a1: BLACK, e5: BLACK, b1: BLACK, d1: BLACK });
        const after = board({ a5: WHITE, b4: WHITE, c3: WHITE, d2: WHITE, a1: BLACK, e5: BLACK, b1: BLACK, d1: BLACK });
        return `<div class="pic">${panel(`${show(start, { e3: 'from', d2: 'target' }, { lit: false })}${arrow}${show(after, { d2: 'put' })}`)}${caption([
            '<b>ななめ</b>の一直線でも勝ち',
            '置く間でも、4つ目を置いてそろえば勝ち'
        ])}</div>`;
    },

    // 勝ち：正方形
    square: () => {
        const start = board({ b4: WHITE, c4: WHITE, b3: WHITE, d2: WHITE, a1: BLACK, e5: BLACK, a5: BLACK, e1: BLACK });
        const after = board({ b4: WHITE, c4: WHITE, b3: WHITE, c3: WHITE, a1: BLACK, e5: BLACK, a5: BLACK, e1: BLACK });
        return `<div class="pic">${panel(`${show(start, { d2: 'from', c3: 'target' }, { lit: false })}${arrow}${show(after, { c3: 'put' })}`)}${caption([
            '自分の4個が、<b>2×2の正方形</b>になっても勝ち',
            '大きさは、隣り合う4マスだけ'
        ])}</div>`;
    },

    // 勝ちにならない並び
    notwin: () => {
        const stuck = board({ a5: WHITE, b5: WHITE, d5: WHITE, e5: WHITE, a1: BLACK, c1: BLACK, e1: BLACK, c3: BLACK });
        const four = !winningSet(stuck.cells, WHITE);
        return `<div class="pic">${panel(show(stuck, { c5: 'ng' }, { lit: false }))}${caption([
            four ? '4個が同じ行にあっても、<b>すき間があれば</b>勝ちではない' : '切れ目なく並ぶこと',
            'すき間に自分か相手の駒が入ると、並びは崩れる'
        ])}</div>`;
    },

    // 引き分け：同じ局面の繰り返し
    draw: () => {
        const a = board({ b4: WHITE, d4: WHITE, a1: WHITE, e1: WHITE, b2: BLACK, d2: BLACK, c5: BLACK, c1: BLACK });
        return `<div class="pic">${panel(show(a, {}, { lit: false }))}${caption([
            '同じ局面（手番も同じ）が<b>3回</b>出たら、<b>引き分け</b>',
            `動かす手が${MAX_MOVE_TURNS}番続いても引き分け`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
