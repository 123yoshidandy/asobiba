/**
 * 遊び方の図：盤と同じ部品（木の盤・線・駒・光る点）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('mill')} の形で入れる（docs/help-pictures.md）
 * 図の中身（ミルの線・取れる駒・動かせるか）は、ゲームの判定（rules.js）から計算する
 *   場面：board / place / move / fly / mill / take / blocked
 */

import { miniBoard } from './art.js';
import { MILLS, NEIGHBORS, ptOf, ptName, formedMills, removableFor, inMill, moveList } from './rules.js';

const WHITE = 1;
const BLACK = 2;

// { 'a7': 1, ... } を { 点の番号: 色 } に直す
const at = (named) => Object.fromEntries(Object.entries(named).map(([name, value]) => [ptOf(name), value]));
const board = (named, extra = {}) => {
    const pieces = at(named);
    const cells = Array(24).fill(0);
    Object.entries(pieces).forEach(([pt, color]) => { cells[pt] = color; });
    return { pieces, cells, ...extra };
};
const show = ({ pieces, cells }, marks = {}, { lit = true, cls = '' } = {}) => miniBoard({
    pieces,
    marks: at(marks),
    mills: lit ? formedMills(cells).map(m => m.pts) : [],
    cls
});

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 盤の見方：入れ子の3つの正方形と、辺の真ん中の4本の線
    board: () => `<div class="pic">${panel(show(board({ a7: WHITE, d7: WHITE, d6: BLACK, g4: BLACK }), {}, { lit: false }))}${caption([
        '3つの正方形と、辺の真ん中を結ぶ4本の線。<b>点は24</b>',
        '駒は点の上に置き、線に沿って動かす'
    ])}</div>`,

    // 置く：空いている点なら、どこにでも置ける
    place: () => {
        const before = board({ a7: WHITE, d6: BLACK, g4: WHITE, d2: BLACK });
        const after = board({ a7: WHITE, d6: BLACK, g4: WHITE, d2: BLACK, b4: WHITE });
        return `<div class="pic">${panel(`${show(before)}${arrow}${show(after, { b4: 'put' })}`)}${caption([
            '空いている点の<b>どこにでも</b>置ける（金の枠が置いた駒）',
            '置いた駒は、動かす段階まで動かせない'
        ])}</div>`;
    },

    // 動かす：線でつながった隣の空き点へ
    move: () => {
        const start = board({ d7: WHITE, a7: BLACK, d6: BLACK, g4: WHITE, d2: BLACK });
        const next = NEIGHBORS[ptOf('d7')].filter(pt => !start.cells[pt]);
        const marks = { d7: 'from', ...Object.fromEntries(next.map(pt => [ptName(pt), 'target'])) };
        const after = board({ g7: WHITE, a7: BLACK, d6: BLACK, g4: WHITE, d2: BLACK });
        return `<div class="pic">${panel(`${show(start, marks, { lit: false })}${arrow}${show(after, { g7: 'put' })}`)}${caption([
            '駒を選ぶと、<b>線でつながった空き点</b>が光る',
            '隣が埋まっている方向へは動けない'
        ])}</div>`;
    },

    // 飛ぶ：盤の上が3つのとき、どの空き点へも
    fly: () => {
        const start = board({ a7: WHITE, g7: WHITE, d1: WHITE, b6: BLACK, f6: BLACK, b2: BLACK, f2: BLACK });
        const after = board({ a7: WHITE, g7: WHITE, c3: WHITE, b6: BLACK, f6: BLACK, b2: BLACK, f2: BLACK });
        return `<div class="pic">${panel(`${show(start, { d1: 'from' }, { lit: false })}${arrow}${show(after, { c3: 'put' }, { lit: false })}`)}${caption([
            '盤の上の駒が<b>3つ</b>になったら、線に関係なく<b>どの空き点へも飛べる</b>',
            '飛べるのは手持ちを置き終えたあと'
        ])}</div>`;
    },

    // ミル：辺と、真ん中の線
    mill: () => {
        const side = board({ a7: WHITE, d7: WHITE, g7: WHITE, d6: BLACK, b4: BLACK });
        const spoke = board({ d7: WHITE, d6: WHITE, d5: WHITE, a7: BLACK, g4: BLACK });
        return `<div class="pic">${panel(`${show(side)}${show(spoke)}`)}${caption([
            '3つが線の上で一列に並ぶとミル（金の線）',
            `正方形の辺と、真ん中の線で、全部で<b>${MILLS.length}通り</b>`,
            'ミルができたら、相手の駒を1つ取る'
        ])}</div>`;
    },

    // 取る駒：ミルの外の駒だけ
    take: () => {
        const start = board({ a7: WHITE, d7: WHITE, g7: WHITE, a1: BLACK, d1: BLACK, g1: BLACK, d3: BLACK, b4: BLACK });
        const marks = {};
        const free = removableFor(start.cells, BLACK);
        start.cells.forEach((s, pt) => {
            if (s !== BLACK) return;
            marks[pt] = free.includes(pt) ? 'remove' : (inMill(start.cells, pt) ? 'guard' : '');
        });
        const after = board({ a7: WHITE, d7: WHITE, g7: WHITE, a1: BLACK, d1: BLACK, g1: BLACK, b4: BLACK });
        return `<div class="pic">${panel(`${miniBoard({ pieces: start.pieces, marks, mills: formedMills(start.cells).map(m => m.pts) })}${arrow}${show(after)}`)}${caption([
            '<b>✕</b>の駒は取れる。<b>盾</b>の駒は、ミルの中なので取れない',
            '相手の駒がすべてミルの中なら、どれでも取れる'
        ])}</div>`;
    },

    // 負けの形のひとつ：動かせる駒がない
    blocked: () => {
        const lost = board({ a1: BLACK, g1: BLACK, a7: BLACK, g7: BLACK, d1: WHITE, a4: WHITE, g4: WHITE, d7: WHITE });
        const stuck = moveList(lost.cells, BLACK, false).length === 0;
        return `<div class="pic">${panel(show(lost, {}, { lit: false }))}${caption([
            stuck ? '黒の駒は、どれも隣が埋まって<b>動かせない</b>。黒の負け' : '動かせる駒が1つもなくなったら負け',
            '駒が2つ以下になっても負け'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
