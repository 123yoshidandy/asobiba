/**
 * 遊び方の図：盤と同じ部品（木の盤・マス・駒・光るマス）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('capture')} の形で入れる（docs/help-pictures.md）
 * 図の中身（動ける先・取られる駒・取ったあとの盤）は、ゲームの判定（rules.js）から計算する
 *   場面：board / place / move / stuck / capture / double / chain / safe / win / draw
 */

import { miniBoard } from './art.js';
import { MAX_MOVE_TURNS } from './game.js';
import { ptOf, ptName, capturedBy, moveList, removeOptions, CELLS, PIECES, WHITE, BLACK } from './rules.js';

// { 'a5': 1, ... } を { マスの番号: 色 } に直す
const at = (named) => Object.fromEntries(Object.entries(named).map(([name, value]) => [ptOf(name), value]));
const board = (named) => {
    const pieces = at(named);
    const cells = Array(CELLS).fill(0);
    Object.entries(pieces).forEach(([pt, color]) => { cells[pt] = color; });
    return { pieces, cells };
};
const show = ({ pieces }, marks = {}) => miniBoard({ pieces, marks: at(marks) });

// 動かして取った後の盤（取れる駒は、rules.js の判定で計算する）。取られる駒のマス名も返す
function play(named, from, to) {
    const { cells } = board(named);
    const color = cells[ptOf(from)];
    cells[ptOf(from)] = 0;
    cells[ptOf(to)] = color;
    const gone = capturedBy(cells, color, ptOf(to));
    const next = { ...named };
    delete next[from];
    next[to] = color;
    gone.forEach(pt => { delete next[ptName(pt)]; });
    return { next, gone: gone.map(ptName) };
}
const caps = (names) => Object.fromEntries(names.map(name => [name, 'cap']));

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic"><div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const scene = (body, rows) => `${panel(body)}${caption(rows)}</div>`;

// 動かして取る：動かす前（動かす駒と、取られる駒の印）→ あと
function captureScene(named, from, to, rows) {
    const { next, gone } = play(named, from, to);
    return scene(`${show(board(named), { [from]: 'from', [to]: 'target', ...caps(gone) })}${arrow}${show(board(next), { [to]: 'put' })}`, rows);
}

const SCENES = {
    // 盤の見方：置き終わった形（中央だけが空く）
    board: () => {
        const named = {};
        const rows = ['a', 'b', 'c', 'd', 'e'];
        for (let y = 1; y <= 5; y++) {
            rows.forEach((col, x) => { if (!(col === 'c' && y === 3)) named[`${col}${y}`] = (x + y) % 2 ? WHITE : BLACK; });
        }
        return scene(show(board(named), { c3: 'target' }), [
            `5列×5行の<b>25マス</b>。駒は各自<b>${PIECES}個</b>（白と黒）`,
            '全部置くと、<b>中央だけが空く</b>'
        ]);
    },

    // 置く：中央以外の空きへ、交互に
    place: () => {
        const before = { b4: WHITE, d4: BLACK, c2: WHITE, a3: BLACK };
        const after = { ...before, e2: BLACK };
        return scene(`${show(board(before), { c3: 'ng' })}${arrow}${show(board(after), { e2: 'put', c3: 'ng' })}`, [
            `最初は、交互に1つずつ、空いているマスへ置く（${PIECES}個ずつ、先手は白）`,
            '<b>中央のマスには置けない</b>。置く間は、駒を動かせない'
        ]);
    },

    // 動かす：縦か横の隣へ1マス
    move: () => {
        const open = { c2: WHITE, a5: BLACK, e4: WHITE, d1: BLACK, a2: WHITE, c4: BLACK };
        const targets = moveList(board(open).cells, WHITE).filter(m => m.from === ptOf('c2')).map(m => ptName(m.to));
        const marks = Object.fromEntries(targets.map(name => [name, 'target']));
        const after = { ...open };
        delete after.c2;
        after.c3 = WHITE;
        return scene(`${show(board(open), { c2: 'from', ...marks })}${arrow}${show(board(after), { c3: 'put' })}`, [
            '全部置いたら、<b>最後に置いた側の相手</b>（先手）から、交互に駒を1つ、<b>縦か横の隣へ1マス</b>動かす',
            '<b>ななめには動けない</b>。行き先は空いているマスだけ（光るマス）'
        ]);
    },

    // 取る：動かした駒ではさむ
    capture: () => captureScene({ a3: WHITE, b3: BLACK, c2: WHITE, d4: BLACK, e1: BLACK, a1: WHITE }, 'c2', 'c3', [
        '駒を動かして、相手の駒を縦か横の直線で<b>自分の駒2つではさむ</b>と、その駒を<b>取れる</b>',
        '取った駒は、盤から取り除く'
    ]),

    // 同時に取る
    double: () => captureScene({ a3: WHITE, b3: BLACK, c5: WHITE, c4: BLACK, c2: WHITE, e1: BLACK, e5: BLACK }, 'c2', 'c3', [
        'いくつかの向きで同時にはさめたら、<b>まとめて取れる</b>',
        '取れるのは、動かした駒のまわりだけ'
    ]),

    // 続けて動かす
    chain: () => {
        const start = { a3: WHITE, b3: BLACK, c2: WHITE, d4: BLACK, d5: WHITE, e1: BLACK, a1: WHITE };
        const first = play(start, 'c2', 'c3');
        // c3 の駒が、続けて d3 へ動くと d4 をはさめる形（rules.js の判定で取れる駒を出す）
        const second = play(first.next, 'c3', 'd3');
        return scene(`${show(board(start), { c2: 'from', c3: 'target', ...caps(first.gone) })}${arrow}${show(board(first.next), { c3: 'from', d3: 'target', ...caps(second.gone) })}${arrow}${show(board(second.next), { d3: 'put' })}`, [
            '取ったら、<b>同じ駒でさらに取れる</b>あいだは、続けて動かす',
            '取れる手がなくなったら、相手の番'
        ]);
    },

    // 動いて入るのは安全
    safe: () => {
        const start = { b3: BLACK, d3: BLACK, c2: WHITE, e1: WHITE };
        const after = { b3: BLACK, d3: BLACK, c3: WHITE, e1: WHITE };
        return scene(`${show(board(start), { c2: 'from', c3: 'target' })}${arrow}${show(board(after), { c3: 'put' })}`, [
            '自分から<b>相手の駒2つの間に動いて入っても</b>、取られない',
            '相手が、あとから動かしてはさむ形のときだけ取られる'
        ]);
    },

    // 動かせないとき：相手の駒を1つ取り除く
    stuck: () => {
        const start = { a5: BLACK, b5: WHITE, a4: WHITE, e1: WHITE };
        const options = removeOptions(board(start).cells, BLACK).map(m => ptName(m.pt));
        const after = { ...start };
        delete after.a4;
        return scene(`${show(board(start), { a5: 'ng', ...caps(options) })}${arrow}${show(board(after), { a5: 'from', a4: 'target' })}`, [
            '動かせる駒が<b>1つもない</b>ときは、相手の駒を<b>1つ取り除く</b>（自分の駒の隣にある駒から。赤い輪）',
            '取り除いたあと、同じ人が動かす'
        ]);
    },

    // 勝ち
    win: () => {
        const start = { a3: WHITE, b3: BLACK, c2: WHITE, e5: WHITE };
        return captureScene(start, 'c2', 'c3', [
            '相手の駒を<b>全部取ったら</b>勝ち',
            '取れた数が多いほうが、盤の上で有利になる'
        ]);
    },

    // 引き分け
    draw: () => {
        const a = { b4: WHITE, d4: WHITE, a1: WHITE, e1: WHITE, b2: BLACK, d2: BLACK, c5: BLACK, c1: BLACK };
        return scene(show(board(a)), [
            '動かす段階で、同じ局面（手番も同じ）が<b>3回</b>出たら、<b>引き分け</b>',
            `動かす番が${MAX_MOVE_TURNS}番続いても引き分け`
        ]);
    }
};

export const pic = (name) => SCENES[name]();
