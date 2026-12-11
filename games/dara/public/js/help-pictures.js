/**
 * 遊び方の図：盤と同じ部品（木の盤・マス・駒・光るマス）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('capture')} の形で入れる（docs/help-pictures.md）
 * 図の中身（3つの並び・置けないマス・動かせるか）は、ゲームの判定（rules.js）から計算する
 *   場面：board / place / four / move / capture / exact / take / blocked
 */

import { miniBoard } from './art.js';
import { ptOf, ptName, formedLines, makesThree, makesFourOrMore, moveList, CELLS, PIECES } from './rules.js';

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
const show = ({ pieces, cells }, marks = {}, { lit = true, cls = '' } = {}) => miniBoard({
    pieces,
    marks: at(marks),
    lines: lit ? formedLines(cells).map(l => l.pts) : [],
    cls
});

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 盤の見方
    board: () => `<div class="pic">${panel(show(board({ a5: WHITE, b4: BLACK, c3: WHITE, d3: BLACK, e2: WHITE, f1: BLACK, b1: WHITE }), {}, { lit: false }))}${caption([
        `6列×5行の<b>30マス</b>。駒は各自<b>${PIECES}個</b>`,
        'マスは、縦と横に隣り合う（ななめには動かない）'
    ])}</div>`,

    // 置く：交互に1つずつ
    place: () => {
        const before = board({ a5: WHITE, d4: BLACK, f3: WHITE, c1: BLACK });
        const after = board({ a5: WHITE, d4: BLACK, f3: WHITE, c1: BLACK, b3: WHITE });
        return `<div class="pic">${panel(`${show(before)}${arrow}${show(after, { b3: 'put' })}`)}${caption([
            `最初は、交互に1つずつ、空いているマスへ置く（${PIECES}個ずつ）`,
            '置いている間は、駒を動かせない'
        ])}</div>`;
    },

    // 置く段階の制限：4つ以上の並びはできない。3つ並びは置けるが、置く間は取れない
    four: () => {
        const start = board({ b3: WHITE, c3: WHITE, d3: WHITE, a1: BLACK, e5: BLACK, f2: BLACK });
        const ng = Object.fromEntries([ptOf('a3'), ptOf('e3')].filter(pt => makesFourOrMore(start.cells, pt, WHITE)).map(pt => [ptName(pt), 'ng']));
        return `<div class="pic">${panel(show(start, ng))}${caption([
            '置く間は、縦か横に<b>4つ以上</b>の並びができるマスには<b>置けない</b>（赤い✕）',
            '3つ並びまでは置けるが、置く間は<b>取れない</b>'
        ])}</div>`;
    },

    // 動かす：縦横に1マス
    move: () => {
        const start = board({ c3: WHITE, b3: BLACK, a5: WHITE, e2: BLACK, f4: WHITE });
        const targets = moveList(start.cells, WHITE).filter(m => m.from === ptOf('c3')).map(m => [ptName(m.to), 'target']);
        const after = board({ c4: WHITE, b3: BLACK, a5: WHITE, e2: BLACK, f4: WHITE });
        return `<div class="pic">${panel(`${show(start, { c3: 'from', ...Object.fromEntries(targets) }, { lit: false })}${arrow}${show(after, { c4: 'put' }, { lit: false })}`)}${caption([
            '全部置いたら、交互に駒を1つ、<b>縦か横に1マス</b>動かす',
            '行き先は<b>空いているマス</b>だけ（光るマス）'
        ])}</div>`;
    },

    // 取る：動かした先で、ちょうど3つ
    capture: () => {
        const start = board({ b3: WHITE, c3: WHITE, d4: WHITE, a1: BLACK, e5: BLACK, f3: BLACK });
        const arrives = makesThree(start.cells, ptOf('d3'), WHITE, ptOf('d4'));
        const after = board({ b3: WHITE, c3: WHITE, d3: WHITE, a1: BLACK, e5: BLACK, f3: BLACK });
        return `<div class="pic">${panel(`${show(start, { d4: 'from', d3: arrives ? 'capture' : 'target' }, { lit: false })}${arrow}${show(after)}`)}${caption([
            '動かした先で、縦か横に<b>ちょうど3つ</b>の並びができたら（金の線）、相手の駒を<b>1つ取れる</b>',
            '並びを崩して作り直せば、何度でも取れる'
        ])}</div>`;
    },

    // 4つ以上は数えない
    exact: () => {
        const start = board({ b3: WHITE, c3: WHITE, d3: WHITE, e4: WHITE, a1: BLACK, f5: BLACK, a5: BLACK });
        const four = !makesThree(start.cells, ptOf('e3'), WHITE, ptOf('e4'));
        const after = board({ b3: WHITE, c3: WHITE, d3: WHITE, e3: WHITE, a1: BLACK, f5: BLACK, a5: BLACK });
        return `<div class="pic">${panel(`${show(start, { e4: 'from', e3: 'target' }, { lit: false })}${arrow}${show(after, { e3: 'put' })}`)}${caption([
            four ? '横に<b>4つ</b>並んでも、取れない（金の線も出ない）' : '4つ以上の並びでは取れない',
            '取れるのは<b>ちょうど3つ</b>のときだけ'
        ])}</div>`;
    },

    // 取る駒：どれでもよい
    take: () => {
        const start = board({ b3: WHITE, c3: WHITE, d3: WHITE, a1: BLACK, b1: BLACK, e5: BLACK, f3: BLACK });
        const marks = Object.fromEntries(Object.keys(start.pieces).filter(pt => start.pieces[pt] === BLACK).map(pt => [ptName(Number(pt)), 'remove']));
        const after = board({ b3: WHITE, c3: WHITE, d3: WHITE, a1: BLACK, b1: BLACK, f3: BLACK });
        return `<div class="pic">${panel(`${show(start, marks)}${arrow}${show(after)}`)}${caption([
            '取る駒は、相手の<b>どの駒でもよい</b>（✕のどれかを押す）',
            '相手の並びの中の駒も取れる'
        ])}</div>`;
    },

    // 勝ち負け：動かせない
    blocked: () => {
        const lost = board({ a5: BLACK, b5: BLACK, a4: BLACK, c5: WHITE, b4: WHITE, a3: WHITE, d2: WHITE });
        const stuck = moveList(lost.cells, BLACK).length === 0;
        return `<div class="pic">${panel(show(lost, {}, { lit: false }))}${caption([
            stuck ? '黒の駒は、どれも隣が埋まって<b>動かせない</b>。黒の負け' : '動かせる駒が1つもなくなったら負け',
            '相手の駒を<b>2つ以下</b>にしても勝ち'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
