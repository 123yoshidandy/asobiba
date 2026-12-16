/**
 * 遊び方の図：盤と同じ部品（木の盤・点・駒・光る点）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('step')} の形で入れる（docs/help-pictures.md）
 * 図の中身（動ける先・入れるか・動かせるか）は、ゲームの判定（rules.js）から計算する
 *   場面：board / step / center / win / draw
 */

import { miniBoard } from './art.js';
import { ptOf, ptName, moveList, mayEnterCenter, initialBoard, PIECES, WHITE, BLACK } from './rules.js';

// { '1': 1, '中': 2, ... }（点の名前 → 色）を { 点の番号: 色 } と、盤の配列に直す
const board = (named) => {
    const pieces = Object.fromEntries(Object.entries(named).map(([name, color]) => [ptOf(name), color]));
    const cells = Array(9).fill(0);
    Object.entries(pieces).forEach(([pt, color]) => { cells[pt] = color; });
    return { pieces, cells };
};
const marked = (marks) => Object.fromEntries(Object.entries(marks).map(([name, mark]) => [ptOf(name), mark]));
const show = ({ pieces }, marks = {}) => miniBoard({ pieces, marks: marked(marks), labels: true });

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// はじめの並び（白が外周の 1〜4、黒が 5〜8）
const start = () => {
    const named = {};
    initialBoard().forEach((color, pt) => { if (color) named[ptName(pt)] = color; });
    return board(named);
};

const SCENES = {
    // 盤の見方
    board: () => `<div class="pic">${panel(show(start()))}${caption([
        `外周の<b>8つの点</b>が輪になり、真ん中に<b>1つの点</b>`,
        `駒は各自<b>${PIECES}個</b>。はじめは、白と黒が外周の半分ずつ。真ん中は空き`,
        '点の名前は、外周が上の左から時計回りに 1〜8、真ん中が「中」'
    ])}</div>`,

    // 外周の隣へ動かす：隣の空き点へ
    step: () => {
        const before = board({ 1: WHITE, 2: WHITE, 3: WHITE, 4: WHITE, 6: BLACK, 7: BLACK, 8: BLACK, 中: BLACK });
        const targets = moveList(before.cells, WHITE).filter(m => m.from === ptOf('4')).map(m => ptName(m.to));
        const after = board({ 1: WHITE, 2: WHITE, 3: WHITE, 5: WHITE, 6: BLACK, 7: BLACK, 8: BLACK, 中: BLACK });
        return `<div class="pic">${panel(`${show(before, { 4: 'from', ...Object.fromEntries(targets.map(name => [name, 'target'])) })}${arrow}${show(after, { 5: 'put' })}`)}${caption([
            '駒を1つ、<b>隣の空いている点</b>へ動かす',
            '外周の駒は、輪の前後の隣へ。行き先は空いている点だけ（光る点）'
        ])}</div>`;
    },

    // 中央に入る：隣に相手の駒があるときだけ
    center: () => {
        const before = start();
        const names = ['1', '2', '3', '4'];
        const marks = {};
        names.forEach(name => {
            const can = mayEnterCenter(before.cells, ptOf(name), WHITE);
            marks[name] = can ? 'from' : 'ng';
        });
        marks['中'] = 'target';
        const after = board({ 1: WHITE, 2: WHITE, 3: WHITE, 中: WHITE, 5: BLACK, 6: BLACK, 7: BLACK, 8: BLACK });
        return `<div class="pic">${panel(`${show(before, marks)}${arrow}${show(after, { 中: 'put' })}`)}${caption([
            '外周の駒が真ん中へ入れるのは、<b>隣のどちらかが相手の駒</b>のときだけ',
            '図の 1 と 4 は入れる。2 と 3 は、両隣が味方なので入れない（✕）',
            '真ん中の駒は、外周の空き点なら、どこへでも動かせる'
        ])}</div>`;
    },

    // 勝ち：相手が動かせない
    win: () => {
        const stuck = board({ 1: WHITE, 2: WHITE, 4: WHITE, 中: WHITE, 5: BLACK, 6: BLACK, 7: BLACK, 8: BLACK });
        const blackMoves = moveList(stuck.cells, BLACK).length;
        return `<div class="pic">${panel(show(stuck, { 3: 'target' }))}${caption([
            blackMoves === 0 ? '黒は、どの駒も動かせない。<b>白の勝ち</b>' : '動かせない側が負け',
            '黒の駒の隣は、すべてふさがっている（空いている 3 へは、黒の駒は届かない）'
        ])}</div>`;
    },

    // 引き分け：同じ局面の繰り返し
    draw: () => {
        const a = board({ 1: WHITE, 2: WHITE, 3: WHITE, 中: WHITE, 5: BLACK, 6: BLACK, 7: BLACK, 8: BLACK });
        return `<div class="pic">${panel(show(a))}${caption([
            '同じ局面（手番も同じ）が<b>3回</b>出たら、<b>引き分け</b>',
            'おたがいに動かせるだけで、ふさげないときに起こる'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
