/**
 * 遊び方の図：盤と同じ部品（木の盤・マス・駒・光るマス）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('jump')} の形で入れる（docs/help-pictures.md）
 * 図の中身（跳べるか・歩ける先・動かせるか）は、ゲームの判定（rules.js）から計算する
 *   場面：board / place / step / jump / bonus / hand / blocked
 */

import { miniBoard } from './art.js';
import { ptOf, ptName, moveList, CELLS, PIECES } from './rules.js';

const WHITE = 1;
const BLACK = 2;

// { 'a5': 1, ... } を { マスの番号: 色 } に直す
const at = (named) => Object.fromEntries(Object.entries(named).map(([name, value]) => [ptOf(name), value]));
const board = (named) => {
    const pieces = at(named);
    const cells = Array(CELLS).fill(0);
    Object.entries(pieces).forEach(([pt, color]) => { cells[pt] = color; });
    return { pieces, cells };
};
const show = ({ pieces }, marks = {}, { cls = '' } = {}) => miniBoard({ pieces, marks: at(marks), cls });

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 盤の見方
    board: () => `<div class="pic">${panel(show(board({ a5: WHITE, b4: BLACK, c3: WHITE, d3: BLACK, e2: WHITE, f1: BLACK, b1: WHITE })))}${caption([
        `6列×5行の<b>30マス</b>。最初は空で、駒は各自<b>${PIECES}個</b>を手元に持つ`,
        'マスは、縦と横に隣り合う（ななめには動かない）'
    ])}</div>`,

    // 置く：手持ちから1つ
    place: () => {
        const before = board({ a5: WHITE, d4: BLACK, f3: WHITE, c1: BLACK });
        const after = board({ a5: WHITE, d4: BLACK, f3: WHITE, c1: BLACK, b3: WHITE });
        return `<div class="pic">${panel(`${show(before)}${arrow}${show(after, { b3: 'put' })}`)}${caption([
            '手持ちの駒を、盤の<b>空いているマスのどこにでも</b>置ける',
            '置くのも、歩くのも、跳ぶのも、<b>1手に1つだけ</b>'
        ])}</div>`;
    },

    // 歩く：縦横に1マス
    step: () => {
        const start = board({ c3: WHITE, b3: BLACK, a5: WHITE, e2: BLACK, f4: WHITE });
        const targets = moveList(start.cells, WHITE).filter(m => m.from === ptOf('c3') && m.over === null).map(m => [ptName(m.to), 'target']);
        const after = board({ c4: WHITE, b3: BLACK, a5: WHITE, e2: BLACK, f4: WHITE });
        return `<div class="pic">${panel(`${show(start, { c3: 'from', ...Object.fromEntries(targets) })}${arrow}${show(after, { c4: 'put' })}`)}${caption([
            '自分の駒を、<b>縦か横に1マス</b>、空いているマスへ歩かせる',
            '行き先は光るマス。ななめには動けない'
        ])}</div>`;
    },

    // 跳ぶ：隣の相手の駒を跳び越す
    jump: () => {
        const start = board({ c3: WHITE, d3: BLACK, b1: WHITE, a4: BLACK, e5: BLACK });
        const jump = moveList(start.cells, WHITE).find(m => m.from === ptOf('c3') && m.over === ptOf('d3'));
        const after = board({ e3: WHITE, b1: WHITE, a4: BLACK, e5: BLACK });
        return `<div class="pic">${panel(`${show(start, { c3: 'from', d3: 'over', ...(jump ? { e3: 'capture' } : {}) })}${arrow}${show(after, { e3: 'put' })}`)}${caption([
            '隣の相手の駒の<b>すぐ先が空いていれば</b>、その駒を<b>跳び越して</b>先のマスに着ける',
            '跳び越された駒（赤い輪）は<b>取り除かれる</b>。跳ぶのは1回だけ'
        ])}</div>`;
    },

    // ボーナス：盤の上の別の相手の駒を1つ取る
    bonus: () => {
        const jumped = board({ e3: WHITE, b1: WHITE, a4: BLACK, e5: BLACK, f1: BLACK });
        const after = board({ e3: WHITE, b1: WHITE, a4: BLACK, f1: BLACK });
        const marks = { a4: 'remove', e5: 'remove', f1: 'remove' };
        return `<div class="pic">${panel(`${show(jumped, marks)}${arrow}${show(after, { e3: 'put' })}`)}${caption([
            '跳んだら、さらに<b>盤の上の別の相手の駒を1つ</b>取り除く（✕のどれかを押す）',
            'どこにある駒でも選べる'
        ])}</div>`;
    },

    // 盤の上に相手の駒が残っていないとき：手持ちから
    hand: () => {
        const start = board({ c3: WHITE, d3: BLACK, b1: WHITE });
        const after = board({ e3: WHITE, b1: WHITE });
        return `<div class="pic">${panel(`${show(start, { c3: 'from', d3: 'over', e3: 'capture' })}${arrow}${show(after, { e3: 'put' })}`)}${caption([
            '跳んだあと、盤の上に相手の駒が<b>もう残っていなければ</b>、相手の<b>手持ちから1つ</b>取り除く（自動）',
            '手持ちがなければ、跳び越した1つだけ'
        ])}</div>`;
    },

    // 勝ち負け：置けず動かせない
    blocked: () => {
        const lost = board({ a5: BLACK, b5: BLACK, a4: BLACK, c5: WHITE, d5: WHITE, b4: WHITE, c4: WHITE, b3: WHITE, a3: WHITE, a2: WHITE });
        const stuck = moveList(lost.cells, BLACK).length === 0;
        return `<div class="pic">${panel(show(lost))}${caption([
            stuck ? '手持ちがなく、黒の駒はどれも<b>動かせない</b>。黒の負け' : '置くことも動かすこともできなくなったら負け',
            '相手の駒（盤の上と手持ち）を<b>全部取って</b>も勝ち'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
