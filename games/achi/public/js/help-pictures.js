/**
 * 遊び方の図：盤と同じ部品（木の盤・点・駒・光る点）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('step')} の形で入れる（docs/help-pictures.md）
 * 図の中身（動ける先・並び・動かせるか）は、ゲームの判定（rules.js）から計算する
 *   場面：board / place / win / step / link / blocked / draw / three
 */

import { miniBoard } from './art.js';
import { ptOf, ptName, moveList, placeList, lineOf, NEIGHBORS, CELLS, PIECES, PIECES_THREE, WHITE, BLACK } from './rules.js';

// { '1': 1, '5': 2, ... }（点の名前 → 色）を { 点の番号: 色 } と、盤の配列に直す
const board = (named) => {
    const pieces = Object.fromEntries(Object.entries(named).map(([name, color]) => [ptOf(name), color]));
    const cells = Array(CELLS).fill(0);
    Object.entries(pieces).forEach(([pt, color]) => { cells[pt] = color; });
    return { pieces, cells };
};
const marked = (marks) => Object.fromEntries(Object.entries(marks).map(([name, mark]) => [ptOf(name), mark]));
const show = ({ pieces }, marks = {}, lit = null) => miniBoard({ pieces, marks: marked(marks), labels: true, lit });

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// 並んだ3つの点を、勝ちの印（win）にして見せる
const winning = (b, color) => {
    const line = lineOf(b.cells, color);
    return { line, marks: Object.fromEntries((line ?? []).map(pt => [ptName(pt), 'win'])) };
};

const SCENES = {
    // 盤の見方
    board: () => `<div class="pic">${panel(show(board({})))}${caption([
        '縦3本・横3本の線の交点が<b>9つ</b>。点の名前は、上の左から 1〜9',
        `駒は各自<b>${PIECES}個</b>。はじめは、盤が空っぽ`,
        '線は、縦・横と、<b>四隅どうしを中央で結ぶ斜め2本</b>'
    ])}</div>`,

    // 置く段階：交互に空き点へ
    place: () => {
        const before = board({ 1: BLACK, 5: WHITE });
        const after = board({ 1: BLACK, 3: WHITE, 5: WHITE });
        return `<div class="pic">${panel(`${show(before, { 3: 'target' })}${arrow}${show(after, { 3: 'put' })}`)}${caption([
            '白から、交互に1つずつ、<b>空いている点</b>に置く',
            `各自${PIECES}個、合わせて8個を置く。置いた駒は、置き終えるまで動かさない`
        ])}</div>`;
    },

    // 勝ち：3つ一直線
    win: () => {
        const diag = board({ 1: WHITE, 5: WHITE, 9: WHITE, 2: BLACK, 3: BLACK, 6: BLACK });
        const row = board({ 7: WHITE, 8: WHITE, 9: WHITE, 1: BLACK, 5: BLACK, 3: BLACK });
        const a = winning(diag, WHITE);
        const b = winning(row, WHITE);
        return `<div class="pic">${panel(`${show(diag, a.marks, a.line)}${show(row, b.marks, b.line)}`)}${caption([
            a.line && b.line ? '自分の駒を<b>3つ一直線</b>（縦・横・斜め）に並べたら、その場で<b>勝ち</b>' : '3つ並べたら勝ち',
            '置いている途中でも、動かしている途中でも同じ',
            '斜めに並べられるのは、四隅と中央の2本だけ'
        ])}</div>`;
    },

    // 動かす段階：線でつながった隣の空き点へ
    step: () => {
        const before = board({ 1: WHITE, 3: WHITE, 5: WHITE, 6: WHITE, 2: BLACK, 4: BLACK, 7: BLACK, 9: BLACK });
        const gap = before.cells.indexOf(0);
        const froms = moveList(before.cells, WHITE).filter(m => m.to === gap).map(m => ptName(m.from));
        const after = board({ 1: WHITE, 3: WHITE, 8: WHITE, 6: WHITE, 2: BLACK, 4: BLACK, 7: BLACK, 9: BLACK });
        return `<div class="pic">${panel(`${show(before, { ...Object.fromEntries(froms.map(name => [name, 'from'])), [ptName(gap)]: 'target' })}${arrow}${show(after, { 8: 'put' })}`)}${caption([
            '8個を置き終えたら、白の番から、駒を<b>線でつながった隣の空き点</b>へ1つずつ動かす',
            '空きは1点だけ。動かせるのは、その点につながった自分の駒だけ（点線の駒）',
            '跳び越えはできない'
        ])}</div>`;
    },

    // 線のつながり：四隅と中央だけが斜めにつながる
    link: () => {
        const corner = board({ 1: WHITE });
        const edge = board({ 2: WHITE });
        const targetsOf = (name) => Object.fromEntries(NEIGHBORS[ptOf(name)].map(pt => [ptName(pt), 'target']));
        return `<div class="pic">${panel(`${show(corner, { 1: 'from', ...targetsOf('1') })}${show(edge, { 2: 'from', ...targetsOf('2') })}`)}${caption([
            '隅（1）は、横の 2・縦の 4・斜めの 5 の3点へ動ける',
            '辺の真ん中（2）は、斜めの線がないので、1・3・5 の3点だけ'
        ])}</div>`;
    },

    // 負け：動かせない
    blocked: () => {
        const stuck = board({ 2: WHITE, 4: WHITE, 5: WHITE, 9: WHITE, 3: BLACK, 6: BLACK, 7: BLACK, 8: BLACK });
        const blackMoves = moveList(stuck.cells, BLACK).length;
        return `<div class="pic">${panel(show(stuck, { 1: 'target' }))}${caption([
            blackMoves === 0 ? '黒の番。空きの 1 につながった駒（2・4・5）は、すべて白。黒は動かせないので、<b>白の勝ち</b>' : '動かせない側が負け',
            '動かす番になって、動かせる駒が1つもなければ負け'
        ])}</div>`;
    },

    // 引き分け：同じ局面の繰り返し
    draw: () => {
        const a = board({ 1: WHITE, 3: WHITE, 6: WHITE, 8: WHITE, 2: BLACK, 4: BLACK, 7: BLACK, 9: BLACK });
        return `<div class="pic">${panel(show(a))}${caption([
            '同じ局面（手番も同じ）が<b>3回</b>出たら、<b>引き分け</b>',
            'おたがいに動かせるだけで、並べられないときに起こる'
        ])}</div>`;
    },

    // 駒3個の遊び方：最初の1手は中央以外
    three: () => {
        const empty = board({});
        const open = Object.fromEntries(placeList(empty.cells, true).map(pt => [ptName(pt), 'target']));
        return `<div class="pic">${panel(show(empty, open))}${caption([
            `駒は各自<b>${PIECES_THREE}個</b>。6個を置き終えたら動かす`,
            '先手の最初の1手は、<b>中央（5）に置けない</b>（光る点のどれかに置く）'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
