/**
 * 遊び方の図：盤と同じ部品（board-svg.js の交点・石の絵）で、盤の一部分の場面を描く
 * 場面の盤は本物の盤（19×19）として組み、取る・並ぶの結果は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goal')} の形で入れる（docs/help-pictures.md）
 *   場面：goal / five / capture / safe / three / captures / restrict
 */

import { SIZE, CENTER, BLACK, WHITE, TOURNAMENT_DIST, cellOf, emptyBoard, capturesAt, lineThrough } from './rules.js';
import { boardSvg } from './board-svg.js';
import { stoneSvg } from './art.js';

const SCALE = 17;   // 図の交点の間（1単位あたりの px）

// [行, 列] の並びから盤を作る
const boardOf = (blacks = [], whites = []) => {
    const board = emptyBoard();
    blacks.forEach(([r, c]) => { board[cellOf(r, c)] = BLACK; });
    whites.forEach(([r, c]) => { board[cellOf(r, c)] = WHITE; });
    return board;
};
const sq = ([r, c]) => cellOf(r, c);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (color) => `<span class="pic-who">${stoneSvg(color)}${color === BLACK ? '黒' : '白'}</span>`;

const SCENES = {
    // 盤全体：5つ並べるか、10個取る
    goal: () => {
        const board = boardOf([[8, 7], [9, 8], [10, 9], [11, 10], [12, 11], [7, 12], [10, 5]], [[8, 8], [9, 9], [10, 10], [9, 5], [8, 11], [11, 7]]);
        const line = lineThrough(board, sq([10, 9]), BLACK) ?? [];
        return `<div class="pic">${panel(boardSvg({ board, win: line, width: 210, className: 'pic-board', labels: false, label: '盤の全体' }))}${caption([
            `${who(BLACK)}が、斜めに<b>5つ並んだ</b>（金の輪）`,
            'または、<b>5組（10個）取る</b>'
        ])}</div>`;
    },

    // 5つ並べる：4つの先に置いて5つにする
    five: () => {
        const row = [[9, 6], [9, 7], [9, 8], [9, 9]];
        const before = boardOf(row, [[9, 5]]);
        const after = boardOf([...row, [9, 10]], [[9, 5]]);
        const options = { rows: [8, 10], cols: [4, 11] };
        const line = lineThrough(after, sq([9, 10]), BLACK) ?? [];
        return `<div class="pic">${panel(`${view(before, { ...options, goal: [sq([9, 10])] })}${arrow}${view(after, { ...options, win: line })}`)}${caption([
            `${who(BLACK)}の4つの先（点線の輪）に置くと、<b>5つ並んで勝ち</b>`,
            '片側を塞がれても、反対側が空いていれば勝ちを狙える'
        ])}</div>`;
    },

    // 挟んで取る：相手の2つを両側から挟むと、その2つが盤から消える
    capture: () => {
        const before = boardOf([[9, 7]], [[9, 8], [9, 9]]);
        const taken = capturesAt(before, sq([9, 10]), BLACK);
        const after = boardOf([[9, 7], [9, 10]], []);
        const options = { rows: [8, 10], cols: [6, 11] };
        return `<div class="pic">${panel(`${view(before, { ...options, goal: [sq([9, 10])] })}${arrow}${view(after, { ...options, put: [sq([9, 10])], mark: taken })}`)}${caption([
            `${who(WHITE)}の<b>ちょうど2つ</b>の両側を${who(BLACK)}が挟んだ`,
            '挟んだ2つ（×）は、<b>盤から取られる</b>'
        ])}</div>`;
    },

    // 自分から挟まれる位置に置いても、取られない
    safe: () => {
        const before = boardOf([[9, 9]], [[9, 7], [9, 10]]);
        const after = boardOf([[9, 8], [9, 9]], [[9, 7], [9, 10]]);
        const options = { rows: [8, 10], cols: [6, 11] };
        return `<div class="pic">${panel(`${view(before, { ...options, goal: [sq([9, 8])] })}${arrow}${view(after, { ...options, put: [sq([9, 8])] })}`)}${caption([
            `${who(BLACK)}が、${who(WHITE)}に挟まれる位置（点線の輪）に自分で置いても、<b>取られない</b>`,
            '取れるのは、挟む側が石を置いたときだけ'
        ])}</div>`;
    },

    // 3つ以上の並びは取れない
    three: () => {
        const board = boardOf([[9, 6], [9, 10]], [[9, 7], [9, 8], [9, 9]]);
        const options = { rows: [8, 10], cols: [5, 11] };
        return `<div class="pic">${panel(view(board, { ...options, put: [sq([9, 10])] }))}${caption([
            `${who(WHITE)}が<b>3つ</b>並んでいるときは、両側を挟んでも取れない`,
            '取れるのは、<b>ちょうど2つ</b>の並びだけ'
        ])}</div>`;
    },

    // 取った組が5つで勝ち
    captures: () => {
        const pair = `<span class="pic-pair">${stoneSvg(WHITE)}${stoneSvg(WHITE)}</span>`;
        const empty = '<span class="pic-pair off"><i></i><i></i></span>';
        return `<div class="pic">${panel(`<span class="pic-pairs">${pair.repeat(3)}${empty.repeat(2)}</span>`)}${caption([
            `${who(BLACK)}は3組（6個）取った。あと<b>2組</b>で勝ち`,
            '5組（10個）取ると、並んでいなくても勝ち'
        ])}</div>`;
    },

    // 制限ルール：先手の2手目は、中央の近くには置けない
    restrict: () => {
        const board = boardOf([[9, 9]], [[8, 10]]);
        const mid = SIZE >> 1;
        const lo = mid - TOURNAMENT_DIST + 1;
        const hi = mid + TOURNAMENT_DIST - 1;
        const options = { rows: [6, 12], cols: [6, 12] };
        return `<div class="pic">${panel(view(board, { ...options, forbid: { rows: [lo, hi], cols: [lo, hi] }, goal: [sq([9, 12]), sq([6, 9]), sq([12, 6])], put: [CENTER] }))}${caption([
            `${who(BLACK)}の1手目は<b>中央</b>（金の輪）`,
            `2手目は、斜線の四角（中央から${TOURNAMENT_DIST - 1}マスまで）の<b>外</b>。点線の輪のようなところに置く`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
